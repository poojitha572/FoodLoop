
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from pwdlib import PasswordHash
from typing import Optional, List
from datetime import datetime
from urllib.parse import quote
from urllib.request import Request, urlopen
import sqlite3
import json
import math

app = FastAPI(title="FoodLoop API")
password_hash = PasswordHash.recommended()


# -------------------- GEOCODING --------------------

@app.get("/geocode")
def geocode_location(address: str):
    if not address.strip():
        raise HTTPException(400, "Enter a location")

    url = (
        "https://nominatim.openstreetmap.org/search"
        f"?format=jsonv2&limit=1&q={quote(address)}"
    )

    request = Request(
        url,
        headers={"User-Agent": "FoodLoopStudentProject/1.0"}
    )

    try:
        with urlopen(request, timeout=10) as response:
            results = json.loads(response.read().decode("utf-8"))

        if not results:
            raise HTTPException(404, "Location not found")

        return {
            "latitude": float(results[0]["lat"]),
            "longitude": float(results[0]["lon"])
        }

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "Could not find this location")


# -------------------- WEBSOCKET --------------------

class ConnectionManager:
    def __init__(self):
        self.active_connections = []

    async def connect(self, websocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast(self, message):
        for connection in self.active_connections[:]:
            try:
                await connection.send_text(message)
            except Exception:
                self.disconnect(connection)


manager = ConnectionManager()


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket)


# -------------------- CORS --------------------

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)


# -------------------- DATABASE --------------------

def get_db():
    conn = sqlite3.connect("foodloop.db", timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 15000")
    return conn


def add_column_if_missing(conn, table, column, definition):
    existing = [
        row["name"]
        for row in conn.execute(
            f"PRAGMA table_info({table})"
        ).fetchall()
    ]

    if column not in existing:
        conn.execute(
            f"ALTER TABLE {table} ADD COLUMN {column} {definition}"
        )


def initialize_database():
    conn = get_db()

    conn.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            role TEXT NOT NULL
        )
    """)

    conn.execute("""
        CREATE TABLE IF NOT EXISTS food_listings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            provider_id INTEGER NOT NULL,
            food_name TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            category TEXT NOT NULL,
            location TEXT NOT NULL,
            deadline TEXT NOT NULL,
            status TEXT DEFAULT 'available'
        )
    """)

    conn.execute("""
        CREATE TABLE IF NOT EXISTS food_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            food_id INTEGER NOT NULL,
            ngo_id INTEGER NOT NULL,
            requested_quantity INTEGER NOT NULL,
            status TEXT DEFAULT 'pending'
        )
    """)

    # Existing listing columns
    add_column_if_missing(conn, "food_listings", "pickup_slots", "TEXT DEFAULT '[]'")
    add_column_if_missing(conn, "food_listings", "latitude", "REAL")
    add_column_if_missing(conn, "food_listings", "longitude", "REAL")

    # Existing request columns
    add_column_if_missing(conn, "food_requests", "pickup_slot", "TEXT")
    add_column_if_missing(conn, "food_requests", "pickup_status", "TEXT DEFAULT 'not_scheduled'")
    add_column_if_missing(conn, "food_requests", "collected_at", "TEXT")

    # NEW: food availability time
    add_column_if_missing(conn, "food_listings", "ready_at", "TEXT")

    # NEW: live tracking information
    add_column_if_missing(conn, "food_requests", "tracking_active", "INTEGER DEFAULT 0")
    add_column_if_missing(conn, "food_requests", "tracking_latitude", "REAL")
    add_column_if_missing(conn, "food_requests", "tracking_longitude", "REAL")
    add_column_if_missing(conn, "food_requests", "tracking_updated_at", "TEXT")
    add_column_if_missing(conn, "food_requests", "estimated_arrival", "TEXT")
    add_column_if_missing(conn, "food_requests", "tracking_started_at", "TEXT")

    conn.commit()
    conn.close()


initialize_database()


# -------------------- MODELS --------------------

class RegisterData(BaseModel):
    name: str
    email: str
    password: str
    role: str


class LoginData(BaseModel):
    email: str
    password: str


class FoodData(BaseModel):
    provider_id: int
    food_name: str
    quantity: int = Field(gt=0)
    category: str
    location: str
    deadline: str
    pickup_slots: Optional[List[str]] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    ready_at: Optional[str] = None


class RequestData(BaseModel):
    food_id: int
    ngo_id: int
    requested_quantity: int = Field(gt=0)
    pickup_slot: Optional[str] = None


class DecisionData(BaseModel):
    status: str


class TrackingLocationData(BaseModel):
    carrier_id: int
    latitude: float
    longitude: float
    estimated_arrival: Optional[str] = None


# -------------------- HELPERS --------------------

def decode_food(food):
    item = dict(food)

    try:
        item["pickup_slots"] = json.loads(
            item.get("pickup_slots") or "[]"
        )
    except (TypeError, ValueError):
        item["pickup_slots"] = []

    return item


def get_reserved_quantity(conn, food_id):
    result = conn.execute("""
        SELECT COALESCE(SUM(requested_quantity), 0) AS reserved
        FROM food_requests
        WHERE food_id = ? AND status = 'pending'
    """, (food_id,)).fetchone()

    return int(result["reserved"])


def calculate_distance(lat1, lon1, lat2, lon2):
    earth_radius = 6371

    lat1 = math.radians(lat1)
    lon1 = math.radians(lon1)
    lat2 = math.radians(lat2)
    lon2 = math.radians(lon2)

    dlat = lat2 - lat1
    dlon = lon2 - lon1

    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1) * math.cos(lat2)
        * math.sin(dlon / 2) ** 2
    )

    return earth_radius * 2 * math.atan2(
        math.sqrt(a), math.sqrt(1 - a)
    )


def get_tracking_request(conn, request_id):
    result = conn.execute("""
        SELECT
            food_requests.*,
            food_listings.provider_id,
            food_listings.food_name,
            food_listings.location,
            food_listings.ready_at,
            users.name AS ngo_name
        FROM food_requests
        JOIN food_listings
            ON food_requests.food_id = food_listings.id
        JOIN users
            ON food_requests.ngo_id = users.id
        WHERE food_requests.id = ?
    """, (request_id,)).fetchone()

    return result


def check_carrier(request, carrier_id):
    if carrier_id not in (
        request["provider_id"],
        request["ngo_id"]
    ):
        raise HTTPException(
            status_code=403,
            detail="Only the provider or assigned NGO can update tracking"
        )


# -------------------- HOME --------------------

@app.get("/")
def home():
    return {"message": "Welcome to FoodLoop API"}


# -------------------- REGISTRATION --------------------

@app.post("/register")
def register(user: RegisterData):
    if user.role not in ["provider", "ngo"]:
        raise HTTPException(400, "Invalid role")

    conn = get_db()

    try:
        hashed_password = password_hash.hash(user.password)

        conn.execute("""
            INSERT INTO users (name, email, password, role)
            VALUES (?, ?, ?, ?)
        """, (
            user.name,
            user.email,
            hashed_password,
            user.role
        ))

        conn.commit()
        return {"message": "Registration successful"}

    except sqlite3.IntegrityError:
        raise HTTPException(400, "Email already registered")

    finally:
        conn.close()


# -------------------- LOGIN --------------------

@app.post("/login")
def login(user: LoginData):
    conn = get_db()

    result = conn.execute(
        "SELECT * FROM users WHERE email = ?",
        (user.email,)
    ).fetchone()

    conn.close()

    if result is None:
        raise HTTPException(401, "User not found")

    if not password_hash.verify(user.password, result["password"]):
        raise HTTPException(401, "Incorrect password")

    return {
        "message": "Login successful",
        "user_id": result["id"],
        "name": result["name"],
        "email": result["email"],
        "role": result["role"]
    }


# -------------------- ADD FOOD --------------------

@app.post("/add-food")
async def add_food(food: FoodData):
    conn = get_db()

    try:
        conn.execute("""
            INSERT INTO food_listings (
                provider_id, food_name, quantity, category,
                location, deadline, pickup_slots,
                latitude, longitude, ready_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            food.provider_id,
            food.food_name,
            food.quantity,
            food.category,
            food.location,
            food.deadline,
            json.dumps(food.pickup_slots or []),
            food.latitude,
            food.longitude,
            food.ready_at
        ))

        conn.commit()

        await manager.broadcast("New food donation added!")

        return {"message": "Food added successfully"}

    finally:
        conn.close()


# -------------------- PROVIDER FOOD --------------------

@app.get("/my-food/{provider_id}")
def my_food(provider_id: int):
    conn = get_db()

    try:
        rows = conn.execute("""
            SELECT * FROM food_listings
            WHERE provider_id = ?
            ORDER BY id DESC
        """, (provider_id,)).fetchall()

        result = []

        for row in rows:
            item = decode_food(row)
            reserved = get_reserved_quantity(conn, item["id"])

            item["reserved_quantity"] = reserved
            item["available_quantity"] = max(
                0, item["quantity"] - reserved
            )

            result.append(item)

        return result

    finally:
        conn.close()


# -------------------- AVAILABLE FOOD --------------------

@app.get("/available-food")
def available_food(
    location: Optional[str] = None,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    radius_km: Optional[float] = None
):
    conn = get_db()

    try:
        rows = conn.execute("""
            SELECT * FROM food_listings
            WHERE status = 'available'
            ORDER BY id DESC
        """).fetchall()

        result = []

        for row in rows:
            item = decode_food(row)

            reserved = get_reserved_quantity(conn, item["id"])
            remaining = max(0, item["quantity"] - reserved)

            if remaining <= 0:
                continue

            item["reserved_quantity"] = reserved
            item["available_quantity"] = remaining
            item["quantity"] = remaining

            if location and location.lower() not in item["location"].lower():
                continue

            if (
                lat is not None and lng is not None
                and item["latitude"] is not None
                and item["longitude"] is not None
            ):
                distance = calculate_distance(
                    lat, lng,
                    item["latitude"], item["longitude"]
                )

                item["distance_km"] = round(distance, 2)

                if radius_km is not None and distance > radius_km:
                    continue
            else:
                item["distance_km"] = None

            result.append(item)

        if lat is not None and lng is not None:
            result.sort(
                key=lambda item: (
                    item["distance_km"] is None,
                    item["distance_km"] or float("inf")
                )
            )

        return result

    finally:
        conn.close()


# -------------------- REQUEST FOOD --------------------

@app.post("/request-food")
async def request_food(request: RequestData):
    conn = get_db()

    try:
        conn.execute("BEGIN IMMEDIATE")

        food = conn.execute("""
            SELECT * FROM food_listings WHERE id = ?
        """, (request.food_id,)).fetchone()

        if food is None or food["status"] != "available":
            raise HTTPException(400, "Food is not available")

        slots = json.loads(food["pickup_slots"] or "[]")

        if slots and request.pickup_slot not in slots:
            raise HTTPException(
                400,
                "Please select a valid pickup slot"
            )

        reserved = get_reserved_quantity(conn, request.food_id)
        remaining = food["quantity"] - reserved

        if request.requested_quantity > remaining:
            raise HTTPException(
                400,
                f"Only {max(0, remaining)} servings are available"
            )

        conn.execute("""
            INSERT INTO food_requests (
                food_id, ngo_id, requested_quantity,
                status, pickup_slot, pickup_status
            )
            VALUES (?, ?, ?, 'pending', ?, ?)
        """, (
            request.food_id,
            request.ngo_id,
            request.requested_quantity,
            request.pickup_slot,
            "scheduled" if request.pickup_slot else "not_scheduled"
        ))

        conn.commit()

        await manager.broadcast("New food request received!")

        return {
            "message": "Food request sent successfully",
            "pickup_slot": request.pickup_slot
        }

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


# -------------------- PROVIDER REQUESTS --------------------

@app.get("/provider-requests/{provider_id}")
def provider_requests(provider_id: int):
    conn = get_db()

    try:
        result = conn.execute("""
            SELECT
                food_requests.*,
                food_listings.food_name,
                food_listings.quantity,
                food_listings.location,
                food_listings.ready_at,
                users.name AS ngo_name
            FROM food_requests
            JOIN food_listings
                ON food_requests.food_id = food_listings.id
            JOIN users
                ON food_requests.ngo_id = users.id
            WHERE food_listings.provider_id = ?
            ORDER BY food_requests.id DESC
        """, (provider_id,)).fetchall()

        return [dict(row) for row in result]

    finally:
        conn.close()


# -------------------- ACCEPT OR REJECT REQUEST --------------------

@app.put("/requests/{request_id}")
async def update_request(request_id: int, decision: DecisionData):
    if decision.status not in ["accepted", "rejected"]:
        raise HTTPException(400, "Invalid decision")

    conn = get_db()

    try:
        conn.execute("BEGIN IMMEDIATE")

        request = conn.execute("""
            SELECT * FROM food_requests WHERE id = ?
        """, (request_id,)).fetchone()

        if request is None:
            raise HTTPException(404, "Request not found")

        if request["status"] != "pending":
            raise HTTPException(400, "Request already processed")

        if decision.status == "accepted":
            food = conn.execute("""
                SELECT * FROM food_listings WHERE id = ?
            """, (request["food_id"],)).fetchone()

            if food is None or food["quantity"] < request["requested_quantity"]:
                raise HTTPException(400, "Not enough food available")

            new_quantity = food["quantity"] - request["requested_quantity"]
            new_status = "available" if new_quantity > 0 else "unavailable"

            conn.execute("""
                UPDATE food_listings
                SET quantity = ?, status = ?
                WHERE id = ?
            """, (
                new_quantity,
                new_status,
                request["food_id"]
            ))

        pickup_status = (
            "scheduled" if request["pickup_slot"] else "not_scheduled"
        )

        conn.execute("""
            UPDATE food_requests
            SET status = ?, pickup_status = ?
            WHERE id = ?
        """, (
            decision.status,
            pickup_status,
            request_id
        ))

        conn.commit()

        await manager.broadcast("Food request status updated!")

        return {
            "message": "Request " + decision.status,
            "pickup_status": pickup_status
        }

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


# -------------------- NGO REQUESTS --------------------

@app.get("/my-requests/{ngo_id}")
def my_requests(ngo_id: int):
    conn = get_db()

    try:
        result = conn.execute("""
            SELECT
                food_requests.*,
                food_listings.food_name,
                food_listings.location,
                food_listings.ready_at,
                food_listings.latitude AS food_latitude,
                food_listings.longitude AS food_longitude
            FROM food_requests
            JOIN food_listings
                ON food_requests.food_id = food_listings.id
            WHERE food_requests.ngo_id = ?
            ORDER BY food_requests.id DESC
        """, (ngo_id,)).fetchall()

        return [dict(row) for row in result]

    finally:
        conn.close()


# -------------------- START LIVE TRACKING --------------------

@app.post("/tracking/start/{request_id}")
async def start_tracking(
    request_id: int,
    carrier_id: int
):
    conn = get_db()

    try:
        request = get_tracking_request(conn, request_id)

        if request is None:
            raise HTTPException(404, "Food request not found")

        check_carrier(request, carrier_id)

        if request["status"] != "accepted":
            raise HTTPException(
                400,
                "Only accepted food requests can be tracked"
            )

        started = datetime.now().isoformat(timespec="seconds")

        conn.execute("""
            UPDATE food_requests
            SET tracking_active = 1,
                tracking_started_at = ?,
                pickup_status = 'in_transit'
            WHERE id = ?
        """, (started, request_id))

        conn.commit()

        await manager.broadcast(json.dumps({
            "type": "tracking_started",
            "request_id": request_id
        }))

        return {
            "message": "Live tracking started",
            "tracking_active": True,
            "tracking_started_at": started
        }

    finally:
        conn.close()


# -------------------- UPDATE LIVE GPS LOCATION --------------------

@app.put("/tracking/update/{request_id}")
async def update_tracking(
    request_id: int,
    data: TrackingLocationData
):
    conn = get_db()

    try:
        request = get_tracking_request(conn, request_id)

        if request is None:
            raise HTTPException(404, "Food request not found")

        check_carrier(request, data.carrier_id)

        if not request["tracking_active"]:
            raise HTTPException(
                400,
                "Live tracking has not been started"
            )

        updated = datetime.now().isoformat(timespec="seconds")

        conn.execute("""
            UPDATE food_requests
            SET tracking_latitude = ?,
                tracking_longitude = ?,
                tracking_updated_at = ?,
                estimated_arrival = ?
            WHERE id = ?
        """, (
            data.latitude,
            data.longitude,
            updated,
            data.estimated_arrival,
            request_id
        ))

        conn.commit()

        tracking_data = {
            "type": "location_update",
            "request_id": request_id,
            "latitude": data.latitude,
            "longitude": data.longitude,
            "estimated_arrival": data.estimated_arrival,
            "updated_at": updated
        }

        await manager.broadcast(json.dumps(tracking_data))

        return {
            "message": "Location updated",
            **tracking_data
        }

    finally:
        conn.close()


# -------------------- GET LIVE TRACKING --------------------

@app.get("/tracking/{request_id}")
def get_tracking(request_id: int):
    conn = get_db()

    try:
        request = get_tracking_request(conn, request_id)

        if request is None:
            raise HTTPException(404, "Food request not found")

        return {
            "request_id": request_id,
            "food_name": request["food_name"],
            "location": request["location"],
            "ready_at": request["ready_at"],
            "pickup_status": request["pickup_status"],
            "tracking_active": bool(request["tracking_active"]),
            "latitude": request["tracking_latitude"],
            "longitude": request["tracking_longitude"],
            "estimated_arrival": request["estimated_arrival"],
            "tracking_updated_at": request["tracking_updated_at"],
            "tracking_started_at": request["tracking_started_at"]
        }

    finally:
        conn.close()


# -------------------- STOP TRACKING / COMPLETE DELIVERY --------------------

@app.put("/tracking/stop/{request_id}")
async def stop_tracking(
    request_id: int,
    carrier_id: int
):
    conn = get_db()

    try:
        request = get_tracking_request(conn, request_id)

        if request is None:
            raise HTTPException(404, "Food request not found")

        check_carrier(request, carrier_id)

        if not request["tracking_active"]:
            raise HTTPException(400, "Tracking is not active")

        completed = datetime.now().isoformat(timespec="seconds")

        conn.execute("""
            UPDATE food_requests
            SET tracking_active = 0,
                pickup_status = 'delivered',
                status = 'collected',
                collected_at = ?
            WHERE id = ?
        """, (completed, request_id))

        conn.commit()

        await manager.broadcast(json.dumps({
            "type": "tracking_stopped",
            "request_id": request_id,
            "pickup_status": "delivered",
            "completed_at": completed
        }))

        return {
            "message": "Delivery completed",
            "tracking_active": False,
            "pickup_status": "delivered",
            "completed_at": completed
        }

    finally:
        conn.close()


# -------------------- MARK FOOD AS COLLECTED --------------------

@app.put("/collect/{request_id}/{ngo_id}")
async def collect_food(request_id: int, ngo_id: int):
    conn = get_db()

    try:
        conn.execute("BEGIN IMMEDIATE")

        request = conn.execute("""
            SELECT * FROM food_requests
            WHERE id = ? AND ngo_id = ?
        """, (request_id, ngo_id)).fetchone()

        if request is None:
            raise HTTPException(404, "Request not found")

        if request["status"] != "accepted":
            raise HTTPException(
                400,
                "Only accepted requests can be collected"
            )

        collected_time = datetime.now().isoformat(timespec="seconds")

        conn.execute("""
            UPDATE food_requests
            SET status = 'collected',
                pickup_status = 'collected',
                tracking_active = 0,
                collected_at = ?
            WHERE id = ?
        """, (collected_time, request_id))

        conn.commit()

        await manager.broadcast("Food collection completed!")

        return {
            "message": "Food collection completed!",
            "pickup_status": "collected",
            "collected_at": collected_time
        }

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


# -------------------- UPDATE FOOD --------------------

@app.put("/food/{food_id}")
async def update_food(food_id: int, food: FoodData):
    conn = get_db()

    try:
        conn.execute("BEGIN IMMEDIATE")

        existing = conn.execute("""
            SELECT * FROM food_listings
            WHERE id = ? AND provider_id = ?
        """, (food_id, food.provider_id)).fetchone()

        if existing is None:
            raise HTTPException(404, "Food listing not found")

        reserved = get_reserved_quantity(conn, food_id)

        if food.quantity < reserved:
            raise HTTPException(
                400,
                f"At least {reserved} servings are reserved"
            )

        pickup_slots = (
            json.dumps(food.pickup_slots)
            if food.pickup_slots is not None
            else existing["pickup_slots"]
        )

        latitude = (
            food.latitude
            if food.latitude is not None
            else existing["latitude"]
        )

        longitude = (
            food.longitude
            if food.longitude is not None
            else existing["longitude"]
        )

        ready_at = (
            food.ready_at
            if food.ready_at is not None
            else existing["ready_at"]
        )

        status = "available" if food.quantity > 0 else "unavailable"

        conn.execute("""
            UPDATE food_listings
            SET food_name = ?,
                quantity = ?,
                category = ?,
                location = ?,
                deadline = ?,
                pickup_slots = ?,
                latitude = ?,
                longitude = ?,
                ready_at = ?,
                status = ?
            WHERE id = ?
        """, (
            food.food_name,
            food.quantity,
            food.category,
            food.location,
            food.deadline,
            pickup_slots,
            latitude,
            longitude,
            ready_at,
            status,
            food_id
        ))

        conn.commit()

        await manager.broadcast("Food listing updated!")

        return {"message": "Food listing updated successfully"}

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


# -------------------- DELETE FOOD --------------------

@app.delete("/food/{food_id}/{provider_id}")
async def delete_food(food_id: int, provider_id: int):
    conn = get_db()

    try:
        result = conn.execute("""
            SELECT * FROM food_listings
            WHERE id = ? AND provider_id = ?
        """, (food_id, provider_id)).fetchone()

        if result is None:
            raise HTTPException(404, "Food listing not found")

        active_requests = conn.execute("""
            SELECT COUNT(*) AS total
            FROM food_requests
            WHERE food_id = ?
            AND status IN ('pending', 'accepted')
        """, (food_id,)).fetchone()["total"]

        if active_requests:
            raise HTTPException(
                400,
                "Cannot delete food with pending or accepted requests"
            )

        conn.execute(
            "DELETE FROM food_listings WHERE id = ?",
            (food_id,)
        )

        conn.commit()

        await manager.broadcast("Food listing deleted!")

        return {"message": "Food listing deleted successfully"}

    finally:
        conn.close()
