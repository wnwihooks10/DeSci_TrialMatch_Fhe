# Decentralized Clinical Trial Matching Service

This project is a cutting-edge **Decentralized Clinical Trial Matching Service**, designed to match patients with suitable clinical trials globally while securely protecting sensitive medical data. The core functionality is powered by **Zama's Fully Homomorphic Encryption technology**, enabling the platform to perform computations on encrypted data without exposing it.

## Addressing a Critical Healthcare Challenge

In the world of medical research, matching patients with appropriate clinical trials can be an arduous process, often riddled with privacy concerns. Patients may hesitate to share their health conditions due to fears of data exposure, while researchers struggle to find eligible participants. This gap not only slows down drug development but also limits patient access to potentially life-saving interventions.

## Embracing Fully Homomorphic Encryption for a Safer Solution

Zama's Fully Homomorphic Encryption (FHE) offers a revolutionary way to bridge this gap. By utilizing FHE, our platform enables patients to submit encrypted health statuses that can be processed without revealing any sensitive information. Clinical trial matches are conducted via homomorphic execution, ensuring the confidentiality of patient data is preserved at every stage of the process. This implementation leverages **Zama's open-source libraries**, such as **Concrete** and the **zama-fhe SDK**, making secure computing not just a promise but a viable reality.

## Core Features of the Service

🌟 **Confidential Patient Health Data Submission**: Patients can submit their health conditions in an FHE-encrypted format, ensuring no private information is disclosed.

🔍 **Global Clinical Trial Matching**: The platform intelligently matches patients with the most suitable clinical trials available worldwide without compromising privacy.

⚡ **Accelerated Drug Development & Recruitment**: By providing a secure environment for patient data, we facilitate faster matching and recruitment processes, ultimately speeding up the R&D of new drugs.

📊 **Value for Patients and Researchers**: The platform serves as a bridge, providing immense value to both patients seeking trials and research institutions looking for subjects, all while maintaining the highest privacy standards.

## Technology Stack

- **Zama FHE SDK**: The primary component for executing operations on encrypted data.
- **Node.js**: A JavaScript runtime for building the backend server.
- **Hardhat**: A development environment for Ethereum-based projects.
- **Solidity**: The programming language for writing smart contracts.
- **MongoDB**: For managing non-relational data storage needs.

## Project Directory Structure

Here’s a glimpse of the project structure:

```
DecSci_TrialMatch_Fhe/
├── contracts/
│   └── DeSci_TrialMatch.sol  # Smart contract for trial matching
├── src/
│   └── main.js               # Main backend logic
├── tests/
│   └── trialMatch.test.js     # Automated tests for the service
├── package.json
└── README.md
```

## Installation Steps

To set up this project locally, please follow these instructions:

1. **Ensure you have Node.js and npm installed**. You can download it from the official Node.js website.
2. **Navigate to the project directory.**
3. Run the following command to install necessary dependencies:

   ```bash
   npm install
   ```

   This command retrieves the required Zama FHE libraries alongside other necessary packages.

## Build and Run Instructions

To compile and test this project, follow the steps below:

1. **Compile the Smart Contracts**:

   ```bash
   npx hardhat compile
   ```

2. **Run the Tests**:

   ```bash
   npx hardhat test
   ```

3. **Start the Development Server**:

   ```bash
   node src/main.js
   ```

   The server will run locally, and you can interact with the application through the provided REST API endpoints.

## Acknowledgements

### Powered by Zama

We extend our heartfelt gratitude to the Zama team for their pioneering work in developing cutting-edge open-source tools that enable the realization of confidential blockchain applications. Their vision and innovations make projects like the Decentralized Clinical Trial Matching Service possible, bringing us closer to transforming healthcare through privacy-enhancing technologies.
