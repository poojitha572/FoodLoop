# 🍃 FoodLoop – Food Waste Management Platform

FoodLoop is a food waste management platform designed to reduce food wastage by connecting food providers with NGOs that can collect and distribute surplus food to people in need.

The platform aims to make surplus food sharing more accessible, organised and efficient through a simple digital solution.

## 🎯 Problem Statement

Large amounts of edible food go to waste while many communities struggle with food insecurity. FoodLoop addresses this gap by providing a platform where food providers can list surplus food and NGOs can discover and request available donations.

## ✨ Key Features

- **Role-Based Access:** Separate interfaces for food providers and NGOs.
- **Food Listings:** Providers can create and manage surplus food listings.
- **Food Requests:** NGOs can browse available food and submit requests.
- **Real-Time Communication:** WebSocket-based communication.
- **Map Integration:** Location-based food discovery using Leaflet.
- **Database Management:** Stores application data using SQLite.

## 🛠️ Tech Stack

| Component | Technology |
|---|---|
| Frontend | React |
| Backend | Python, FastAPI |
| Database | SQLite |
| Maps | Leaflet |
| Real-Time Communication | WebSockets |
| Development Tools | VS Code, Git, GitHub |

## 📁 Project Structure

```text
FoodLoop/
│
├── backend/
│   └── main.py
│
├── frontend/
│   ├── public/
│   ├── src/
│   ├── package.json
│   └── vite.config.js
│
├── demo.py
├── .gitignore
└── README.md
```

## ⚙️ Getting Started

### Prerequisites

- Python 3
- Node.js and npm
- Git

### 1. Clone the repository

```bash
git clone https://github.com/poojitha572/FoodLoop.git
cd FoodLoop
```

### 2. Set up the backend

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment:

**Windows:**
```bash
.venv\Scripts\activate
```

Install the backend dependencies required by the project, then start the FastAPI server:

```bash
uvicorn main:app --reload
```

### 3. Set up the frontend

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL displayed by Vite in your browser.

## 🌱 Project Goal

FoodLoop aims to encourage responsible food distribution, reduce avoidable food waste and strengthen connections between food providers and organisations working to support communities.

---

**Developed as a student project.**
