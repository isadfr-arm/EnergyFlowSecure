// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract EnergyFlowSecureFHE is ZamaEthereumConfig {

    // ---------------------------------------------------------
    // Struct storing encrypted and public energy-related values
    // ---------------------------------------------------------
    struct EncryptedFlowRecord {
        string facility;
        string metric;
        euint32 encryptedReading;
        uint256 auxiliaryValueA;
        uint256 auxiliaryValueB;
        string notes;
        address submitter;
        uint256 timestamp;
        uint32 clearReading;
        bool validated;
    }

    // ---------------------------------------------------------
    // Storage mappings
    // ---------------------------------------------------------
    mapping(string => EncryptedFlowRecord) private records;
    string[] private recordIds;

    // ---------------------------------------------------------
    // Events
    // ---------------------------------------------------------
    event RecordSubmitted(string indexed recordId, address indexed submitter);
    event DecryptionConfirmed(string indexed recordId, uint32 reading);

    // ---------------------------------------------------------
    // Constructor
    // ---------------------------------------------------------
    constructor() ZamaEthereumConfig() {
        // Initialization logic for FHE backend configuration
    }

    // ---------------------------------------------------------
    // Submits encrypted data set
    // ---------------------------------------------------------
    function submitRecord(
        string calldata recordId,
        string calldata facility,
        string calldata metric,
        externalEuint32 encryptedReading,
        bytes calldata proof,
        uint256 auxiliaryValueA,
        uint256 auxiliaryValueB,
        string calldata notes
    ) external {
        // Ensure record does not already exist
        require(bytes(records[recordId].facility).length == 0, "Record already exists");

        // Validate encrypted payload initialization
        euint32 prepared = FHE.fromExternal(encryptedReading, proof);
        require(FHE.isInitialized(prepared), "Invalid encrypted input");

        // Store new encrypted record
        records[recordId] = EncryptedFlowRecord({
            facility: facility,
            metric: metric,
            encryptedReading: prepared,
            auxiliaryValueA: auxiliaryValueA,
            auxiliaryValueB: auxiliaryValueB,
            notes: notes,
            submitter: msg.sender,
            timestamp: block.timestamp,
            clearReading: 0,
            validated: false
        });

        // Allows contract to operate on the encrypted value
        FHE.allowThis(records[recordId].encryptedReading);

        // Makes the ciphertext decryptable through verification mechanism
        FHE.makePubliclyDecryptable(records[recordId].encryptedReading);

        // Save index reference
        recordIds.push(recordId);

        emit RecordSubmitted(recordId, msg.sender);
    }

    // ---------------------------------------------------------
    // Confirms decryption of a stored encrypted value
    // ---------------------------------------------------------
    function confirmDecryption(
        string calldata recordId,
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        // Ensure record exists
        require(bytes(records[recordId].facility).length > 0, "Record not found");
        
        // Ensure not previously validated
        require(!records[recordId].validated, "Already validated");

        // Prepare ciphertext collection for validation
        bytes32;
        list[0] = FHE.toBytes32(records[recordId].encryptedReading);

        // Check proof validity
        FHE.checkSignatures(list, abiEncodedClearValue, decryptionProof);

        // Decode clear numeric output
        uint32 decoded = abi.decode(abiEncodedClearValue, (uint32));

        // Update state
        records[recordId].clearReading = decoded;
        records[recordId].validated = true;

        emit DecryptionConfirmed(recordId, decoded);
    }

    // ---------------------------------------------------------
    // View encrypted reading
    // ---------------------------------------------------------
    function getEncryptedReading(
        string calldata recordId
    ) external view returns (euint32) {
        require(bytes(records[recordId].facility).length > 0, "Record not found");
        return records[recordId].encryptedReading;
    }

    // ---------------------------------------------------------
    // Returns full record metadata
    // ---------------------------------------------------------
    function getRecord(
        string calldata recordId
    )
        external
        view
        returns (
            string memory facility,
            string memory metric,
            uint256 auxiliaryValueA,
            uint256 auxiliaryValueB,
            string memory notes,
            address submitter,
            uint256 timestamp,
            bool validated,
            uint32 clearReading
        )
    {
        require(bytes(records[recordId].facility).length > 0, "Record not found");

        EncryptedFlowRecord storage rec = records[recordId];

        return (
            rec.facility,
            rec.metric,
            rec.auxiliaryValueA,
            rec.auxiliaryValueB,
            rec.notes,
            rec.submitter,
            rec.timestamp,
            rec.validated,
            rec.clearReading
        );
    }

    // ---------------------------------------------------------
    // Lists all record identifiers
    // ---------------------------------------------------------
    function listRecordIds() external view returns (string[] memory) {
        return recordIds;
    }

    // ---------------------------------------------------------
    // Performs homomorphic comparison on encrypted values
    // ---------------------------------------------------------
    function compareEncryptedReadings(
        string calldata idA,
        string calldata idB
    ) external view returns (euint32) {
        require(bytes(records[idA].facility).length > 0, "IdA not found");
        require(bytes(records[idB].facility).length > 0, "IdB not found");

        // Homomorphic subtraction example (result is still encrypted)
        euint32 result = FHE.sub(
            records[idA].encryptedReading,
            records[idB].encryptedReading
        );

        return result;
    }

    // ---------------------------------------------------------
    // Encrypted addition
    // ---------------------------------------------------------
    function sumEncryptedReadings(
        string calldata idA,
        string calldata idB
    ) external view returns (euint32) {
        require(bytes(records[idA].facility).length > 0, "IdA not found");
        require(bytes(records[idB].facility).length > 0, "IdB not found");

        euint32 result = FHE.add(
            records[idA].encryptedReading,
            records[idB].encryptedReading
        );
        return result;
    }

    // ---------------------------------------------------------
    // Encrypted scaling with public factors
    // ---------------------------------------------------------
    function scaleEncryptedReading(
        string calldata recordId,
        uint32 scalar
    ) external view returns (euint32) {
        require(bytes(records[recordId].facility).length > 0, "Record not found");

        euint32 result = FHE.mul(
            records[recordId].encryptedReading,
            FHE.asEuint32(scalar)
        );
        return result;
    }

    // ---------------------------------------------------------
    // Checks if engine is active
    // ---------------------------------------------------------
    function isAvailable() public pure returns (bool) {
        return true;
    }

    // ---------------------------------------------------------
    // Retrieves count of stored encrypted entries
    // ---------------------------------------------------------
    function recordCount() external view returns (uint256) {
        return recordIds.length;
    }

    // ---------------------------------------------------------
    // Updates auxiliary metadata values
    // ---------------------------------------------------------
    function updateAuxiliaryData(
        string calldata recordId,
        uint256 newValA,
        uint256 newValB
    ) external {
        require(bytes(records[recordId].facility).length > 0, "Record not found");
        require(msg.sender == records[recordId].submitter, "Unauthorized");

        records[recordId].auxiliaryValueA = newValA;
        records[recordId].auxiliaryValueB = newValB;
    }

    // ---------------------------------------------------------
    // Updates notes
    // ---------------------------------------------------------
    function updateNotes(
        string calldata recordId,
        string calldata newNotes
    ) external {
        require(bytes(records[recordId].facility).length > 0, "Record not found");
        require(msg.sender == records[recordId].submitter, "Unauthorized");

        records[recordId].notes = newNotes;
    }

    // ---------------------------------------------------------
    // Deletes a record entirely
    // ---------------------------------------------------------
    function removeRecord(string calldata recordId) external {
        require(bytes(records[recordId].facility).length > 0, "Record not found");
        require(msg.sender == records[recordId].submitter, "Unauthorized");

        delete records[recordId];

        // Remove id from index list
        for (uint256 i = 0; i < recordIds.length; i++) {
            if (keccak256(bytes(recordIds[i])) == keccak256(bytes(recordId))) {
                recordIds[i] = recordIds[recordIds.length - 1];
                recordIds.pop();
                break;
            }
        }
    }
}
