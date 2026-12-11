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
- **Map Integration:** Location-based food discovery using Leaflet and OpenStreetMap.
- **Geocoding:** Converts location searches into geographic coordinates.
- **Database Management:** Stores application data using SQLite.

## 🛠️ Tech Stack

| Component | Technology |
|---|---|
| Frontend | React 19 |
| Build Tool | Vite |
| Backend | Python, FastAPI |
| Database | SQLite |
| Maps | Leaflet, React Leaflet, OpenStreetMap |
| Real-Time Communication | WebSockets |
| Authentication | pwdlib |
| Code Linting | Oxlint |
| Version Control | Git, GitHub |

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

### 1. Clone the Repository

```bash
git clone https://github.com/poojitha572/FoodLoop.git
cd FoodLoop
```

### 2. Set Up the Backend

Navigate to the backend directory:

```bash
cd backend
```

Create a virtual environment:

```bash
python -m venv .venv
```

Activate it on Windows:

```bash
.venv\Scripts\activate
```

Install the required dependencies:

```bash
pip install fastapi "uvicorn[standard]" "pwdlib[argon2]"
```

Start the backend server:

```bash
uvicorn main:app --reload
```

The backend runs at:

`http://127.0.0.1:8000`

Interactive API documentation:

`http://127.0.0.1:8000/docs`

### 3. Set Up the Frontend

Open a separate terminal and navigate to the frontend directory:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Open the local URL displayed by Vite in your browser.

### 4. Additional Frontend Commands

Build the frontend for production:

```bash
npm run build
```

Run code linting:

```bash
npm run lint
```

## 🔗 Application Communication

The React frontend communicates with the FastAPI backend through HTTP requests and WebSocket connections.

- **REST API:** `http://127.0.0.1:8000`
- **WebSocket:** `ws://127.0.0.1:8000/ws`
- **Geocoding:** OpenStreetMap Nominatim

The frontend and backend should both be running locally during development.

## 🌱 Project Goal

FoodLoop aims to encourage responsible food distribution, reduce avoidable food waste and strengthen connections between food providers and organisations working to support communities.

---

**Developed as a student project.**

## ?? Application Screenshots

### FoodLoop Interface

![FoodLoop Screenshot 1](screenshots/foodloop-1.png)

![FoodLoop Screenshot 2](screenshots/foodloop-2.png)

![FoodLoop Screenshot 3](screenshots/foodloop-3.png)

![FoodLoop Screenshot 4](screenshots/foodloop-4.png)

![FoodLoop Screenshot 5](screenshots/foodloop-5.png)

