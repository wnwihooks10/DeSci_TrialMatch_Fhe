pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract DeSciTrialMatchFHE is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    address public owner;
    mapping(address => bool) public isProvider;
    mapping(address => uint256) public lastSubmissionTime;
    mapping(address => uint256) public lastDecryptionRequestTime;
    uint256 public cooldownSeconds = 60; // Default cooldown: 1 minute

    bool public paused = false;

    struct PatientData {
        euint32 age;
        euint32 conditionCode;
        euint32 severityScore;
        euint32 locationCode;
    }

    struct TrialData {
        euint32 conditionCode;
        euint32 minSeverity;
        euint32 maxSeverity;
        euint32 locationCode;
    }

    struct DecryptionContext {
        uint256 batchId;
        bytes32 stateHash;
        bool processed;
    }

    mapping(uint256 => mapping(address => PatientData)) public patientSubmissions;
    mapping(uint256 => TrialData) public trialData;
    mapping(uint256 => DecryptionContext) public decryptionContexts;

    uint256 public currentBatchId = 0;
    bool public batchOpen = false;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event CooldownSecondsChanged(uint256 oldCooldown, uint256 newCooldown);
    event Paused(address account);
    event Unpaused(address account);
    event BatchOpened(uint256 batchId);
    event BatchClosed(uint256 batchId);
    event PatientDataSubmitted(address indexed patient, uint256 batchId);
    event TrialDataSubmitted(uint256 batchId);
    event DecryptionRequested(uint256 indexed requestId, uint256 batchId);
    event DecryptionCompleted(uint256 indexed requestId, uint256 batchId, uint256 matchCount);

    error NotOwner();
    error NotProvider();
    error PausedState();
    error CooldownActive();
    error BatchNotOpen();
    error BatchAlreadyOpen();
    error InvalidBatch();
    error ReplayAttempt();
    error StateMismatch();
    error InvalidProof();
    error NotInitialized();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!isProvider[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert PausedState();
        _;
    }

    modifier checkSubmissionCooldown(address _addr) {
        if (block.timestamp < lastSubmissionTime[_addr] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    modifier checkDecryptionCooldown(address _addr) {
        if (block.timestamp < lastDecryptionRequestTime[_addr] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    constructor() {
        owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function addProvider(address provider) external onlyOwner {
        isProvider[provider] = true;
        emit ProviderAdded(provider);
    }

    function removeProvider(address provider) external onlyOwner {
        isProvider[provider] = false;
        emit ProviderRemoved(provider);
    }

    function setCooldownSeconds(uint256 newCooldown) external onlyOwner {
        require(newCooldown > 0, "Cooldown must be positive");
        emit CooldownSecondsChanged(cooldownSeconds, newCooldown);
        cooldownSeconds = newCooldown;
    }

    function pause() external onlyOwner whenNotPaused {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    function openBatch() external onlyOwner whenNotPaused {
        if (batchOpen) revert BatchAlreadyOpen();
        currentBatchId++;
        batchOpen = true;
        emit BatchOpened(currentBatchId);
    }

    function closeBatch() external onlyOwner whenNotPaused {
        if (!batchOpen) revert BatchNotOpen();
        batchOpen = false;
        emit BatchClosed(currentBatchId);
    }

    function submitPatientData(
        euint32 _age,
        euint32 _conditionCode,
        euint32 _severityScore,
        euint32 _locationCode
    ) external whenNotPaused checkSubmissionCooldown(msg.sender) {
        if (!batchOpen) revert BatchNotOpen();

        _initIfNeeded(_age);
        _initIfNeeded(_conditionCode);
        _initIfNeeded(_severityScore);
        _initIfNeeded(_locationCode);

        patientSubmissions[currentBatchId][msg.sender] = PatientData({
            age: _age,
            conditionCode: _conditionCode,
            severityScore: _severityScore,
            locationCode: _locationCode
        });
        lastSubmissionTime[msg.sender] = block.timestamp;
        emit PatientDataSubmitted(msg.sender, currentBatchId);
    }

    function submitTrialData(
        euint32 _conditionCode,
        euint32 _minSeverity,
        euint32 _maxSeverity,
        euint32 _locationCode
    ) external onlyProvider whenNotPaused {
        if (!batchOpen) revert BatchNotOpen();

        _initIfNeeded(_conditionCode);
        _initIfNeeded(_minSeverity);
        _initIfNeeded(_maxSeverity);
        _initIfNeeded(_locationCode);

        trialData[currentBatchId] = TrialData({
            conditionCode: _conditionCode,
            minSeverity: _minSeverity,
            maxSeverity: _maxSeverity,
            locationCode: _locationCode
        });
        emit TrialDataSubmitted(currentBatchId);
    }

    function requestMatchCount(uint256 _batchId) external whenNotPaused checkDecryptionCooldown(msg.sender) {
        if (_batchId == 0 || _batchId > currentBatchId) revert InvalidBatch();

        euint32 encryptedMatchCount = _computeEncryptedMatchCount(_batchId);

        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(encryptedMatchCount);

        bytes32 stateHash = _hashCiphertexts(cts);

        uint256 requestId = FHE.requestDecryption(cts, this.myCallback.selector);
        decryptionContexts[requestId] = DecryptionContext({ batchId: _batchId, stateHash: stateHash, processed: false });
        lastDecryptionRequestTime[msg.sender] = block.timestamp;

        emit DecryptionRequested(requestId, _batchId);
    }

    function myCallback(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        if (decryptionContexts[requestId].processed) revert ReplayAttempt();
        // Security: Replay protection ensures this callback is processed only once.

        DecryptionContext memory ctx = decryptionContexts[requestId];
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(_computeEncryptedMatchCount(ctx.batchId));

        bytes32 currentHash = _hashCiphertexts(cts);
        // Security: State hash verification ensures the contract state (specifically the ciphertexts to be decrypted)
        // has not changed since the decryption was requested. This prevents scenarios where the data changes
        // after the request but before decryption, leading to inconsistent results or vulnerabilities.
        if (currentHash != ctx.stateHash) revert StateMismatch();

        if (!FHE.checkSignatures(requestId, cleartexts, proof)) revert InvalidProof();

        uint256 matchCount = abi.decode(cleartexts, (uint256));
        decryptionContexts[requestId].processed = true;

        emit DecryptionCompleted(requestId, ctx.batchId, matchCount);
    }

    function _computeEncryptedMatchCount(uint256 _batchId) internal view returns (euint32) {
        euint32 encryptedMatchCount = FHE.asEuint32(0);
        TrialData memory trial = trialData[_batchId];

        _requireInitialized(trial.conditionCode);
        _requireInitialized(trial.minSeverity);
        _requireInitialized(trial.maxSeverity);
        _requireInitialized(trial.locationCode);

        address[] memory patients = new address[](1); // Simplified for example
        patients[0] = address(0x1234); // Example patient address

        for (uint256 i = 0; i < patients.length; i++) {
            PatientData memory patient = patientSubmissions[_batchId][patients[i]];

            _requireInitialized(patient.conditionCode);
            _requireInitialized(patient.severityScore);
            _requireInitialized(patient.locationCode);

            ebool isMatch = FHE.eq(patient.conditionCode, trial.conditionCode);
            isMatch = FHE.and(isMatch, FHE.ge(patient.severityScore, trial.minSeverity));
            isMatch = FHE.and(isMatch, FHE.le(patient.severityScore, trial.maxSeverity));
            isMatch = FHE.and(isMatch, FHE.eq(patient.locationCode, trial.locationCode));

            encryptedMatchCount = FHE.add(encryptedMatchCount, FHE.ite(isMatch, FHE.asEuint32(1), FHE.asEuint32(0)));
        }
        return encryptedMatchCount;
    }

    function _hashCiphertexts(bytes32[] memory cts) internal pure returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }

    function _initIfNeeded(euint32 x) internal {
        if (!FHE.isInitialized(x)) FHE.init(x);
    }

    function _requireInitialized(euint32 x) internal view {
        if (!FHE.isInitialized(x)) revert NotInitialized();
    }
}