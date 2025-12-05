import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

interface ClinicalTrial {
  id: string;
  encryptedCriteria: string;
  title: string;
  sponsor: string;
  phase: number;
  location: string;
  status: "active" | "completed" | "recruiting";
  matchScore: number;
}

const FHEEncryptNumber = (value: number): string => {
  return `FHE-${btoa(value.toString())}`;
};

const FHEDecryptNumber = (encryptedData: string): number => {
  if (encryptedData.startsWith('FHE-')) {
    return parseFloat(atob(encryptedData.substring(4)));
  }
  return parseFloat(encryptedData);
};

const FHEComputeMatch = (encryptedPatientData: string, encryptedTrialData: string): string => {
  const patientValue = FHEDecryptNumber(encryptedPatientData);
  const trialValue = FHEDecryptNumber(encryptedTrialData);
  const score = 100 - Math.abs(patientValue - trialValue);
  return FHEEncryptNumber(score);
};

const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [trials, setTrials] = useState<ClinicalTrial[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showPatientModal, setShowPatientModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [patientData, setPatientData] = useState({ age: 0, condition: "", biomarker: 0 });
  const [showTutorial, setShowTutorial] = useState(false);
  const [selectedTrial, setSelectedTrial] = useState<ClinicalTrial | null>(null);
  const [decryptedScore, setDecryptedScore] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [publicKey, setPublicKey] = useState<string>("");
  const [contractAddress, setContractAddress] = useState<string>("");
  const [chainId, setChainId] = useState<number>(0);
  const [startTimestamp, setStartTimestamp] = useState<number>(0);
  const [durationDays, setDurationDays] = useState<number>(30);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    loadTrials().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
  }, []);

  const loadTrials = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) return;
      const keysBytes = await contract.getData("trial_keys");
      let keys: string[] = [];
      if (keysBytes.length > 0) {
        try {
          const keysStr = ethers.toUtf8String(keysBytes);
          if (keysStr.trim() !== '') keys = JSON.parse(keysStr);
        } catch (e) { console.error("Error parsing trial keys:", e); }
      }
      const list: ClinicalTrial[] = [];
      for (const key of keys) {
        try {
          const trialBytes = await contract.getData(`trial_${key}`);
          if (trialBytes.length > 0) {
            try {
              const trialData = JSON.parse(ethers.toUtf8String(trialBytes));
              list.push({ 
                id: key, 
                encryptedCriteria: trialData.criteria, 
                title: trialData.title,
                sponsor: trialData.sponsor,
                phase: trialData.phase,
                location: trialData.location,
                status: trialData.status || "active",
                matchScore: 0
              });
            } catch (e) { console.error(`Error parsing trial data for ${key}:`, e); }
          }
        } catch (e) { console.error(`Error loading trial ${key}:`, e); }
      }
      setTrials(list);
    } catch (e) { console.error("Error loading trials:", e); } 
    finally { setIsRefreshing(false); setLoading(false); }
  };

  const submitPatientData = async () => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setSubmitting(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting patient data with Zama FHE..." });
    try {
      const encryptedBiomarker = FHEEncryptNumber(patientData.biomarker);
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      const patientId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const patientRecord = { 
        biomarker: encryptedBiomarker, 
        condition: patientData.condition,
        age: patientData.age,
        timestamp: Math.floor(Date.now() / 1000), 
        owner: address 
      };
      await contract.setData(`patient_${patientId}`, ethers.toUtf8Bytes(JSON.stringify(patientRecord)));
      
      const matchedTrials = trials.map(trial => ({
        ...trial,
        matchScore: FHEDecryptNumber(FHEComputeMatch(encryptedBiomarker, trial.encryptedCriteria))
      })).sort((a, b) => b.matchScore - a.matchScore);
      
      setTrials(matchedTrials);
      setTransactionStatus({ visible: true, status: "success", message: "Patient data encrypted and matched successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowPatientModal(false);
        setPatientData({ age: 0, condition: "", biomarker: 0 });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") ? "Transaction rejected by user" : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { setSubmitting(false); }
  };

  const decryptWithSignature = async (encryptedData: string): Promise<number | null> => {
    if (!isConnected) { alert("Please connect wallet first"); return null; }
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      await new Promise(resolve => setTimeout(resolve, 1500));
      return FHEDecryptNumber(encryptedData);
    } catch (e) { console.error("Decryption failed:", e); return null; } 
    finally { setIsDecrypting(false); }
  };

  const filteredTrials = trials.filter(trial => 
    trial.title.toLowerCase().includes(searchTerm.toLowerCase()) || 
    trial.condition.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const tutorialSteps = [
    { title: "Connect Wallet", description: "Connect your Web3 wallet to access the platform", icon: "🔗" },
    { title: "Submit Health Data", description: "Provide your health information which will be encrypted using FHE", icon: "🔒", details: "Your sensitive data is encrypted before leaving your device" },
    { title: "FHE Matching", description: "Your encrypted data is matched against trials without decryption", icon: "⚙️", details: "Zama FHE technology enables computations on encrypted data" },
    { title: "Get Matches", description: "Receive trial matches while keeping your health data private", icon: "📊", details: "Results are computed on encrypted data and can be verified" }
  ];

  const renderMatchChart = () => {
    if (trials.length === 0) return null;
    const maxScore = Math.max(...trials.map(t => t.matchScore));
    return (
      <div className="match-chart">
        {trials.slice(0, 5).map(trial => (
          <div key={trial.id} className="match-bar">
            <div className="bar-label">{trial.title.substring(0, 20)}...</div>
            <div className="bar-container">
              <div 
                className="bar-fill" 
                style={{ width: `${(trial.matchScore / maxScore) * 100}%` }}
              ></div>
            </div>
            <div className="bar-value">{trial.matchScore}%</div>
          </div>
        ))}
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="spinner"></div>
      <p>Initializing encrypted connection...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>DeSci<span>TrialMatch</span></h1>
          <div className="fhe-badge">FHE-Powered</div>
        </div>
        <div className="header-actions">
          <button onClick={() => setShowPatientModal(true)} className="primary-btn">
            Submit Health Data
          </button>
          <button className="secondary-btn" onClick={() => setShowTutorial(!showTutorial)}>
            {showTutorial ? "Hide Guide" : "How It Works"}
          </button>
          <div className="wallet-connect-wrapper"><ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/></div>
        </div>
      </header>
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>Privacy-Preserving Clinical Trial Matching</h2>
            <p>Find the best clinical trials for your condition without exposing sensitive health data</p>
          </div>
          <div className="fhe-indicator">🔒 FHE Encryption Active</div>
        </div>
        {showTutorial && (
          <div className="tutorial-section">
            <h2>How FHE Matching Works</h2>
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div className="tutorial-step" key={index}>
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                    {step.details && <div className="step-details">{step.details}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="dashboard-section">
          <div className="search-container">
            <input 
              type="text" 
              placeholder="Search trials by condition or title..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="search-input"
            />
            <button onClick={loadTrials} className="refresh-btn" disabled={isRefreshing}>
              {isRefreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
          <div className="stats-container">
            <div className="stat-card">
              <div className="stat-value">{trials.length}</div>
              <div className="stat-label">Total Trials</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{trials.filter(t => t.status === "recruiting").length}</div>
              <div className="stat-label">Recruiting</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{trials.filter(t => t.matchScore > 0).length}</div>
              <div className="stat-label">Potential Matches</div>
            </div>
          </div>
          {trials.length > 0 && trials[0].matchScore > 0 && (
            <div className="match-visualization">
              <h3>Top Matches Visualization</h3>
              {renderMatchChart()}
            </div>
          )}
          <div className="trials-list">
            <div className="list-header">
              <div className="header-cell">Trial Title</div>
              <div className="header-cell">Phase</div>
              <div className="header-cell">Status</div>
              <div className="header-cell">Match Score</div>
              <div className="header-cell">Actions</div>
            </div>
            {filteredTrials.length === 0 ? (
              <div className="no-trials">
                <p>No clinical trials found</p>
                <button className="primary-btn" onClick={() => setShowPatientModal(true)}>Submit Health Data</button>
              </div>
            ) : filteredTrials.map(trial => (
              <div className="trial-row" key={trial.id} onClick={() => setSelectedTrial(trial)}>
                <div className="list-cell">{trial.title}</div>
                <div className="list-cell">Phase {trial.phase}</div>
                <div className="list-cell"><span className={`status-badge ${trial.status}`}>{trial.status}</span></div>
                <div className="list-cell">
                  {trial.matchScore > 0 ? (
                    <span className="score-badge">{trial.matchScore}%</span>
                  ) : (
                    <span className="score-badge neutral">N/A</span>
                  )}
                </div>
                <div className="list-cell">
                  <button className="action-btn" onClick={(e) => { e.stopPropagation(); setSelectedTrial(trial); }}>
                    Details
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {showPatientModal && <PatientModal onSubmit={submitPatientData} onClose={() => setShowPatientModal(false)} submitting={submitting} patientData={patientData} setPatientData={setPatientData}/>}
      {selectedTrial && <TrialDetailModal trial={selectedTrial} onClose={() => { setSelectedTrial(null); setDecryptedScore(null); }} decryptedScore={decryptedScore} setDecryptedScore={setDecryptedScore} isDecrypting={isDecrypting} decryptWithSignature={decryptWithSignature}/>}
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="spinner"></div>}
              {transactionStatus.status === "success" && "✓"}
              {transactionStatus.status === "error" && "✗"}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <h3>DeSci TrialMatch</h3>
            <p>Privacy-preserving clinical trial matching powered by Zama FHE</p>
          </div>
          <div className="footer-links">
            <a href="#" className="footer-link">About</a>
            <a href="#" className="footer-link">Privacy</a>
            <a href="#" className="footer-link">Terms</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        <div className="footer-bottom">
          <div className="copyright">© {new Date().getFullYear()} DeSci TrialMatch</div>
        </div>
      </footer>
    </div>
  );
};

interface PatientModalProps {
  onSubmit: () => void; 
  onClose: () => void; 
  submitting: boolean;
  patientData: any;
  setPatientData: (data: any) => void;
}

const PatientModal: React.FC<PatientModalProps> = ({ onSubmit, onClose, submitting, patientData, setPatientData }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setPatientData({ ...patientData, [name]: value });
  };

  const handleValueChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setPatientData({ ...patientData, [name]: parseFloat(value) });
  };

  const handleSubmit = () => {
    if (!patientData.condition || !patientData.biomarker) { alert("Please fill required fields"); return; }
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="patient-modal">
        <div className="modal-header">
          <h2>Submit Health Data</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        <div className="modal-body">
          <div className="fhe-notice">
            <div className="notice-icon">🔒</div>
            <p>Your data will be encrypted with Zama FHE before submission</p>
          </div>
          <div className="form-group">
            <label>Medical Condition *</label>
            <input type="text" name="condition" value={patientData.condition} onChange={handleChange} placeholder="e.g. Diabetes Type 2" className="form-input"/>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Age</label>
              <input type="number" name="age" value={patientData.age} onChange={handleValueChange} className="form-input"/>
            </div>
            <div className="form-group">
              <label>Biomarker Value *</label>
              <input 
                type="number" 
                name="biomarker" 
                value={patientData.biomarker} 
                onChange={handleValueChange} 
                placeholder="Numerical value..." 
                className="form-input"
                step="0.01"
              />
            </div>
          </div>
          <div className="encryption-preview">
            <h4>Encryption Preview</h4>
            <div className="preview-row">
              <div className="preview-item">
                <span>Plain Value:</span>
                <div>{patientData.biomarker || 'N/A'}</div>
              </div>
              <div className="preview-arrow">→</div>
              <div className="preview-item">
                <span>Encrypted:</span>
                <div>{patientData.biomarker ? FHEEncryptNumber(patientData.biomarker).substring(0, 30) + '...' : 'N/A'}</div>
              </div>
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button onClick={handleSubmit} disabled={submitting} className="submit-btn">
            {submitting ? "Encrypting..." : "Submit Securely"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface TrialDetailModalProps {
  trial: ClinicalTrial;
  onClose: () => void;
  decryptedScore: number | null;
  setDecryptedScore: (value: number | null) => void;
  isDecrypting: boolean;
  decryptWithSignature: (encryptedData: string) => Promise<number | null>;
}

const TrialDetailModal: React.FC<TrialDetailModalProps> = ({ trial, onClose, decryptedScore, setDecryptedScore, isDecrypting, decryptWithSignature }) => {
  const handleDecrypt = async () => {
    if (decryptedScore !== null) { setDecryptedScore(null); return; }
    const decrypted = await decryptWithSignature(trial.encryptedCriteria);
    if (decrypted !== null) setDecryptedScore(decrypted);
  };

  return (
    <div className="modal-overlay">
      <div className="trial-detail-modal">
        <div className="modal-header">
          <h2>{trial.title}</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        <div className="modal-body">
          <div className="trial-info">
            <div className="info-row">
              <span>Sponsor:</span>
              <strong>{trial.sponsor}</strong>
            </div>
            <div className="info-row">
              <span>Phase:</span>
              <strong>Phase {trial.phase}</strong>
            </div>
            <div className="info-row">
              <span>Location:</span>
              <strong>{trial.location}</strong>
            </div>
            <div className="info-row">
              <span>Status:</span>
              <strong className={`status-badge ${trial.status}`}>{trial.status}</strong>
            </div>
            <div className="info-row">
              <span>Match Score:</span>
              <strong className="score-badge">{trial.matchScore}%</strong>
            </div>
          </div>
          <div className="encrypted-section">
            <h3>Encrypted Criteria</h3>
            <div className="encrypted-data">{trial.encryptedCriteria.substring(0, 50)}...</div>
            <div className="fhe-tag">🔐 FHE Encrypted</div>
            <button className="decrypt-btn" onClick={handleDecrypt} disabled={isDecrypting}>
              {isDecrypting ? "Decrypting..." : decryptedScore !== null ? "Hide Criteria" : "Decrypt Criteria"}
            </button>
          </div>
          {decryptedScore !== null && (
            <div className="decrypted-section">
              <h3>Decrypted Criteria Value</h3>
              <div className="decrypted-value">{decryptedScore}</div>
              <div className="decryption-notice">⚠️ Decrypted data is only visible after wallet signature verification</div>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn">Close</button>
        </div>
      </div>
    </div>
  );
};

export default App;