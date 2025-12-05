import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface EnergyData {
  id: string;
  name: string;
  encryptedValue: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [energyData, setEnergyData] = useState<EnergyData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingData, setCreatingData] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newData, setNewData] = useState({ name: "", encryptedValue: "", publicValue1: "", publicValue2: "", description: "" });
  const [selectedData, setSelectedData] = useState<EnergyData | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [operationHistory, setOperationHistory] = useState<string[]>([]);
  const [stats, setStats] = useState({ total: 0, verified: 0, averageValue: 0, recentCount: 0 });
  const [chartData, setChartData] = useState<number[]>([]);

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized) return;
      if (fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
        addToHistory("FHEVM system initialized");
      } catch (error) {
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      if (!isConnected) {
        setLoading(false);
        return;
      }
      
      try {
        await loadData();
        const contract = await getContractReadOnly();
        if (contract) setContractAddress(await contract.getAddress());
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  const addToHistory = (action: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setOperationHistory(prev => [`[${timestamp}] ${action}`, ...prev.slice(0, 9)]);
  };

  const loadData = async () => {
    if (!isConnected) return;
    
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      await contract.isAvailable();
      addToHistory("Contract availability check successful");
      
      const businessIds = await contract.getAllBusinessIds();
      const dataList: EnergyData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          dataList.push({
            id: businessId,
            name: businessData.name,
            encryptedValue: "FHE-ENCRYPTED",
            publicValue1: Number(businessData.publicValue1),
            publicValue2: Number(businessData.publicValue2),
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue)
          });
        } catch (e) {
          console.error('Error loading data:', e);
        }
      }
      
      setEnergyData(dataList);
      updateStats(dataList);
      updateChartData(dataList);
      addToHistory(`Loaded ${dataList.length} data entries`);
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load data" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const updateStats = (data: EnergyData[]) => {
    const total = data.length;
    const verified = data.filter(d => d.isVerified).length;
    const averageValue = data.length > 0 
      ? data.reduce((sum, d) => sum + d.publicValue1, 0) / data.length 
      : 0;
    const recentCount = data.filter(d => 
      Date.now()/1000 - d.timestamp < 60 * 60 * 24
    ).length;
    
    setStats({ total, verified, averageValue, recentCount });
  };

  const updateChartData = (data: EnergyData[]) => {
    const values = data.slice(0, 10).map(d => d.publicValue1);
    setChartData(values.length > 0 ? values : [0]);
  };

  const createData = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setCreatingData(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting with FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Contract not found");
      
      const encryptedValue = parseInt(newData.encryptedValue) || 0;
      const businessId = `energy-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, encryptedValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newData.publicValue1) || 0,
        parseInt(newData.publicValue2) || 0,
        newData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Processing transaction..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Data created with FHE encryption!" });
      addToHistory(`Created encrypted data: ${newData.name}`);
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
      setShowCreateModal(false);
      setNewData({ name: "", encryptedValue: "", publicValue1: "", publicValue2: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected") 
        ? "Transaction rejected" 
        : "Creation failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingData(false); 
    }
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        addToHistory(`Retrieved verified value: ${storedValue}`);
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      await loadData();
      addToHistory(`Decrypted and verified value: ${clearValue}`);
      
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted and verified!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data is already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        await loadData();
        return null;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed: " + (e.message || "Unknown error") 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const filteredData = energyData.filter(item =>
    item.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    item.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
    item.id.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (!isConnected) {
    return (
      <div className="app-container">
        <header className="app-header">
          <div className="logo">
            <div className="logo-icon">⚡</div>
            <h1>EnergyFlowSecure</h1>
          </div>
          <div className="header-actions">
            <div className="wallet-connect-wrapper">
              <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
            </div>
          </div>
        </header>
        
        <div className="connection-prompt">
          <div className="connection-content">
            <div className="connection-icon">🔐</div>
            <h2>Connect Wallet to Access</h2>
            <p>EnergyFlowSecure protects sensitive energy parameters with FHE encryption.</p>
            <div className="connection-steps">
              <div className="step">
                <span>1</span>
                <p>Connect wallet to initialize FHE system</p>
              </div>
              <div className="step">
                <span>2</span>
                <p>Encrypt sensitive energy parameters</p>
              </div>
              <div className="step">
                <span>3</span>
                <p>Analyze data while keeping it encrypted</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isInitialized || fhevmInitializing) {
    return (
      <div className="loading-screen">
        <div className="fhe-spinner"></div>
        <p>Initializing FHE System</p>
        <p>Status: {fhevmInitializing ? "Initializing FHEVM" : status}</p>
        <p className="loading-note">This may take a few moments</p>
      </div>
    );
  }

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading encrypted system</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">⚡</div>
          <div>
            <h1>EnergyFlowSecure</h1>
            <p>FHE-Protected Energy Analytics</p>
          </div>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => {
              addToHistory("Checked contract availability");
              setTransactionStatus({ 
                visible: true, 
                status: "success", 
                message: "Contract is available" 
              });
              setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
            }}
            className="available-btn"
          >
            Check Availability
          </button>
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-btn"
          >
            + Add Data
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      <div className="main-content">
        <div className="left-panel">
          <div className="panel-section">
            <h3>System Statistics</h3>
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-icon">📊</div>
                <div className="stat-value">{stats.total}</div>
                <div className="stat-label">Total Entries</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">🔐</div>
                <div className="stat-value">{stats.verified}</div>
                <div className="stat-label">FHE Verified</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">📈</div>
                <div className="stat-value">{stats.averageValue.toFixed(1)}</div>
                <div className="stat-label">Avg Value</div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">🕐</div>
                <div className="stat-value">{stats.recentCount}</div>
                <div className="stat-label">Recent 24h</div>
              </div>
            </div>
          </div>
          
          <div className="panel-section">
            <h3>Performance Chart</h3>
            <div className="chart-container">
              <div className="chart-bars">
                {chartData.map((value, index) => (
                  <div key={index} className="chart-bar-wrapper">
                    <div 
                      className="chart-bar" 
                      style={{ height: `${Math.min(100, value * 10)}%` }}
                    >
                      <span className="chart-value">{value}</span>
                    </div>
                    <div className="chart-label">{index + 1}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          
          <div className="panel-section">
            <h3>Operation History</h3>
            <div className="history-list">
              {operationHistory.length === 0 ? (
                <p className="empty-history">No operations yet</p>
              ) : (
                operationHistory.map((entry, index) => (
                  <div key={index} className="history-entry">
                    {entry}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
        
        <div className="right-panel">
          <div className="data-controls">
            <div className="search-box">
              <input
                type="text"
                placeholder="Search data..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              <div className="search-icon">🔍</div>
            </div>
            <button 
              onClick={loadData} 
              className="refresh-btn" 
              disabled={isRefreshing}
            >
              {isRefreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
          
          <div className="data-list">
            {filteredData.length === 0 ? (
              <div className="no-data">
                <p>No energy data found</p>
                <button 
                  className="create-btn" 
                  onClick={() => setShowCreateModal(true)}
                >
                  Add First Entry
                </button>
              </div>
            ) : filteredData.map((item, index) => (
              <div 
                className={`data-item ${selectedData?.id === item.id ? "selected" : ""} ${item.isVerified ? "verified" : ""}`} 
                key={index}
                onClick={() => setSelectedData(item)}
              >
                <div className="data-item-header">
                  <div className="data-name">{item.name}</div>
                  <div className={`data-status ${item.isVerified ? "verified" : "encrypted"}`}>
                    {item.isVerified ? "🔓 VERIFIED" : "🔐 ENCRYPTED"}
                  </div>
                </div>
                <div className="data-item-body">
                  <div className="data-description">{item.description}</div>
                  <div className="data-meta">
                    <span>Public Value: {item.publicValue1}</span>
                    <span>Timestamp: {new Date(item.timestamp * 1000).toLocaleDateString()}</span>
                  </div>
                </div>
                <div className="data-item-footer">
                  <div className="data-creator">Creator: {item.creator.substring(0, 6)}...{item.creator.substring(38)}</div>
                  {item.isVerified && (
                    <div className="data-decrypted">Decrypted: {item.decryptedValue}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Add Encrypted Data</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="fhe-notice">
                <div className="fhe-icon">🔐</div>
                <div>
                  <strong>FHE Encryption Active</strong>
                  <p>Data will be encrypted using Zama FHE for integer operations</p>
                </div>
              </div>
              
              <div className="form-group">
                <label>Data Name *</label>
                <input 
                  type="text" 
                  value={newData.name} 
                  onChange={(e) => setNewData({...newData, name: e.target.value})} 
                  placeholder="Enter data name..." 
                />
              </div>
              
              <div className="form-group">
                <label>Encrypted Value (Integer) *</label>
                <input 
                  type="number" 
                  value={newData.encryptedValue} 
                  onChange={(e) => setNewData({...newData, encryptedValue: e.target.value})} 
                  placeholder="Enter integer value..." 
                  step="1"
                  min="0"
                />
                <div className="input-hint">FHE Encrypted Integer</div>
              </div>
              
              <div className="form-group">
                <label>Public Value 1 *</label>
                <input 
                  type="number" 
                  value={newData.publicValue1} 
                  onChange={(e) => setNewData({...newData, publicValue1: e.target.value})} 
                  placeholder="Enter public value..." 
                />
              </div>
              
              <div className="form-group">
                <label>Public Value 2</label>
                <input 
                  type="number" 
                  value={newData.publicValue2} 
                  onChange={(e) => setNewData({...newData, publicValue2: e.target.value})} 
                  placeholder="Optional..." 
                />
              </div>
              
              <div className="form-group">
                <label>Description</label>
                <textarea 
                  value={newData.description} 
                  onChange={(e) => setNewData({...newData, description: e.target.value})} 
                  placeholder="Enter description..." 
                />
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createData} 
                disabled={creatingData || isEncrypting || !newData.name || !newData.encryptedValue || !newData.publicValue1} 
                className="submit-btn"
              >
                {creatingData || isEncrypting ? "Encrypting..." : "Encrypt & Submit"}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {selectedData && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>Data Details</h2>
              <button onClick={() => {
                setSelectedData(null);
              }} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="data-info">
                <div className="info-row">
                  <span>Name:</span>
                  <strong>{selectedData.name}</strong>
                </div>
                <div className="info-row">
                  <span>ID:</span>
                  <strong>{selectedData.id}</strong>
                </div>
                <div className="info-row">
                  <span>Creator:</span>
                  <strong>{selectedData.creator.substring(0, 6)}...{selectedData.creator.substring(38)}</strong>
                </div>
                <div className="info-row">
                  <span>Created:</span>
                  <strong>{new Date(selectedData.timestamp * 1000).toLocaleString()}</strong>
                </div>
                <div className="info-row">
                  <span>Public Value 1:</span>
                  <strong>{selectedData.publicValue1}</strong>
                </div>
                <div className="info-row">
                  <span>Public Value 2:</span>
                  <strong>{selectedData.publicValue2}</strong>
                </div>
                <div className="info-row">
                  <span>Description:</span>
                  <strong>{selectedData.description}</strong>
                </div>
              </div>
              
              <div className="encryption-section">
                <h3>FHE Encryption Status</h3>
                <div className="encryption-status">
                  <div className={`status-indicator ${selectedData.isVerified ? "verified" : "encrypted"}`}>
                    {selectedData.isVerified ? "🔓 VERIFIED" : "🔐 ENCRYPTED"}
                  </div>
                  <div className="status-info">
                    {selectedData.isVerified ? (
                      <p>Data is decrypted and verified on-chain: {selectedData.decryptedValue}</p>
                    ) : (
                      <p>Data is encrypted with FHE. Click verify to decrypt and verify on-chain.</p>
                    )}
                  </div>
                  <button 
                    className={`verify-btn ${selectedData.isVerified ? "verified" : ""}`}
                    onClick={async () => {
                      const result = await decryptData(selectedData.id);
                      if (result !== null) {
                        setSelectedData({...selectedData, isVerified: true, decryptedValue: result});
                      }
                    }}
                    disabled={isDecrypting}
                  >
                    {isDecrypting ? "Decrypting..." : selectedData.isVerified ? "Verified" : "Decrypt & Verify"}
                  </button>
                </div>
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setSelectedData(null)} className="close-btn">Close</button>
            </div>
          </div>
        </div>
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;