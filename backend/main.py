from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
import logging
import sys
import os

# Add the local searoute library to path
sys.path.append("/Volumes/SSD MAC  MINI 2025/Applications/Antigravity/Sea Distances/Eurostat -sea routes/searoute-1.4.3")
from searoute import searoute

app = FastAPI()

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Adjust in production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

import httpx
from typing import Optional

import json
import os

# Load actual Eurostat ports
try:
    with open("locations.json", "r", encoding="utf-8") as f:
        LOCATIONS = json.load(f)
except FileNotFoundError:
    LOCATIONS = []
    print("Warning: locations.json not found")

def load_live_vessels():
    try:
        with open("live_vessels.json", "r", encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return []

class RouteRequest(BaseModel):
    origin: list[float]  # [longitude, latitude]
    destination: list[float] # [longitude, latitude]
    midpoint: Optional[list[float]] = None

class AddPortRequest(BaseModel):
    name: str
    country: str
    lat: float
    lng: float

# In-memory route cache for instant replies
# Key: f"{o_lng},{o_lat}_{m_lng},{m_lat}_{d_lng},{d_lat}" (midpoint is optional)
# Value: {"length": ..., "geometry": ...}
ROUTE_CACHE = {} # [longitude, latitude]

class WeatherRequest(BaseModel):
    route_coords: list[list[float]] # list of [lon, lat]
    speed: float # knots

@app.post("/api/route")
async def calculate_route(req: RouteRequest):
    try:
        origin_pt = req.origin
        dest_pt = req.destination
        mid_pt = req.midpoint
        
        # Build cache key
        cache_key = f"{origin_pt[0]},{origin_pt[1]}_"
        if mid_pt:
            cache_key += f"{mid_pt[0]},{mid_pt[1]}_"
        cache_key += f"{dest_pt[0]},{dest_pt[1]}"
        
        # Check cache
        if cache_key in ROUTE_CACHE:
            print(f"Cache hit for route: {cache_key}")
            return ROUTE_CACHE[cache_key]
        
        # Determine routing logic
        if mid_pt:
            route1 = searoute(origin_pt, mid_pt)
            route2 = searoute(mid_pt, dest_pt)
            
            combined_length = route1["properties"]["length"] + route2["properties"]["length"]
            combined_coords = route1["geometry"]["coordinates"] + route2["geometry"]["coordinates"][1:]
            
            result = {
                "type": "Feature",
                "properties": {"length": combined_length, "units": "nautical miles"},
                "geometry": {
                    "type": "LineString",
                    "coordinates": combined_coords
                }
            }
        else:
            route = searoute(origin_pt, dest_pt)
            result = route
            
        # Save to cache
        ROUTE_CACHE[cache_key] = result
        return result
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/search")
async def search_locations(q: str, filter_type: Optional[str] = None):
    q = q.lower()
    results = []
    
    # Combine static locations and live vessels
    all_locations = LOCATIONS.copy()
    if not filter_type or filter_type == "vessel":
        all_locations.extend(load_live_vessels())
    
    for loc in all_locations:
        if filter_type and loc.get("type", "unknown") != filter_type:
            continue
            
        name_match = "name" in loc and q in str(loc["name"]).lower()
        imo_match = "imo" in loc and q in str(loc["imo"]).lower()
        code_match = "code" in loc and q in str(loc.get("code", "")).lower()
        
        if name_match or imo_match or code_match:
            results.append(loc)
        
        # Limit results so we don't send 4000 items if they type 'a'
        if len(results) >= 25: 
            break
            
    return results

@app.post("/api/add_port")
async def add_port(req: AddPortRequest):
    try:
        new_port = {
            "name": req.name,
            "type": "port",
            "lat": req.lat,
            "lng": req.lng,
            "code": "CUSTM",
            "country": req.country
        }
        
        # Add to in-memory list so it's instantly searchable
        LOCATIONS.append(new_port)
        
        # Add to disk so it persists
        try:
            with open("locations.json", "r", encoding="utf-8") as f:
                data = json.load(f)
        except Exception:
            data = []
            
        data.append(new_port)
        
        with open("locations.json", "w", encoding="utf-8") as f:
            json.dump(data, f)
            
        return {"status": "success", "port": new_port}
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/all_ports")
async def get_all_ports():
    return LOCATIONS

@app.get("/api/all_vessels")
async def get_all_vessels():
    return load_live_vessels()

@app.post("/api/weather")
async def check_weather(request: WeatherRequest):
    coords = request.route_coords
    if not coords or len(coords) < 2:
        return {"adjustment_pct": 0, "avg_wave": 0, "avg_wind": 0}
        
    # Sample 3 points along the route (start, middle, end)
    samples = [
        coords[0],
        coords[len(coords)//2],
        coords[-1]
    ]
    
    total_wave = 0
    total_wind = 0
    valid_points = 0
    
    async with httpx.AsyncClient() as client:
        for pt in samples:
            lon, lat = pt
            # Open-Meteo API
            url = f"https://marine-api.open-meteo.com/v1/marine?latitude={lat}&longitude={lon}&current=wave_height&hourly=wind_wave_height"
            try:
                resp = await client.get(url)
                if resp.status_code == 200:
                    data = resp.json()
                    wave_height = data.get("current", {}).get("wave_height", 0)
                    total_wave += wave_height if wave_height else 0
                    valid_points += 1
            except Exception as e:
                pass
                
    avg_wave = total_wave / valid_points if valid_points > 0 else 1.5 # fallback 1.5m
    
    # Rough weather penalty logic based on standard maritime formulas
    # Beaufort ~ Wave Height correlation. >2m is rough.
    if avg_wave > 3.0:
        penalty_pct = 15.0 # 15% worse performance
    elif avg_wave > 2.0:
        penalty_pct = 5.0
    else:
        penalty_pct = 0.0 # calm
        
    return {
        "avg_wave_meters": round(avg_wave, 2),
        "adjustment_pct": penalty_pct,
        "message": "Rough seas" if penalty_pct > 0 else "Calm seas expected"
    }

# Serve the frontend static files
app.mount("/", StaticFiles(directory="../frontend", html=True), name="frontend")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
