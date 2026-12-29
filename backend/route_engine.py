# route_engine.py
# Custom Dijkstra-based routing engine for shortest-path calculation,
# ETA estimation, and dynamic re-routing on Congested/Blocked road segments.

import heapq
import math

# Speed assumptions (km/h) per road condition (Synopsis Section 5.5 & 5.6)
SPEED_BY_CONDITION = {
    "Clear": 40.0,
    "Congested": 15.0,
    "Blocked": 0.0,
}

# Penalty multiplier applied to edge weight when a segment is Congested
CONGESTED_PENALTY = 2.5


def haversine_km(lat1, lng1, lat2, lng2):
    """Calculate great-circle distance in kilometers between two GPS points."""
    R = 6371.0
    phi1 = math.radians(float(lat1))
    phi2 = math.radians(float(lat2))
    dphi = math.radians(float(lat2) - float(lat1))
    dlambda = math.radians(float(lng2) - float(lng1))

    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return R * c


# Weighted road-network graph (Bareilly, UP — matching seeded delivery locations)
NODES = {
    "N_CIVIL": {"name": "Civil Lines", "lat": 28.3670, "lng": 79.4304},
    "N_SUBHASH": {"name": "Subhash Nagar", "lat": 28.3720, "lng": 79.4350},
    "N_KUTCHERY": {"name": "Kutchery Road", "lat": 28.3600, "lng": 79.4200},
    "N_IZAT": {"name": "Izatnagar", "lat": 28.3550, "lng": 79.4150},
    "N_RAMPUR": {"name": "Rampur Garden", "lat": 28.3800, "lng": 79.4450},
    "N_PILIBHIT": {"name": "Pilibhit Bypass", "lat": 28.3900, "lng": 79.4500},
    "N_CANT": {"name": "Cantonment Area", "lat": 28.3450, "lng": 79.4050},
    "N_BADAUN": {"name": "Badaun Road", "lat": 28.3300, "lng": 79.3900},
    "N_CHOWK": {"name": "Chowk Bazaar", "lat": 28.3640, "lng": 79.4260},
    "N_SHYAM": {"name": "Shyamganj Crossing", "lat": 28.3690, "lng": 79.4390},
    "N_SAT": {"name": "Satellite Bus Stand", "lat": 28.3760, "lng": 79.4400},
    "N_DELA": {"name": "Delapeer Crossing", "lat": 28.3840, "lng": 79.4360},
}

# Bidirectional road segments connecting nodes (multiple paths for dynamic re-routing)
BASE_SEGMENTS = [
    ("seg_01", "Civil Lines – Subhash Nagar Rd", "N_CIVIL", "N_SUBHASH"),
    ("seg_02", "Civil Lines – Chowk Bazaar Rd", "N_CIVIL", "N_CHOWK"),
    ("seg_03", "Civil Lines – Shyamganj Rd", "N_CIVIL", "N_SHYAM"),
    ("seg_04", "Subhash Nagar – Rampur Garden Rd", "N_SUBHASH", "N_RAMPUR"),
    ("seg_05", "Subhash Nagar – Delapeer Rd", "N_SUBHASH", "N_DELA"),
    ("seg_06", "Shyamganj – Satellite Rd", "N_SHYAM", "N_SAT"),
    ("seg_07", "Satellite – Rampur Garden Rd", "N_SAT", "N_RAMPUR"),
    ("seg_08", "Satellite – Pilibhit Bypass Rd", "N_SAT", "N_PILIBHIT"),
    ("seg_09", "Rampur Garden – Pilibhit Bypass Rd", "N_RAMPUR", "N_PILIBHIT"),
    ("seg_10", "Delapeer – Pilibhit Bypass Rd", "N_DELA", "N_PILIBHIT"),
    ("seg_11", "Delapeer – Rampur Garden Rd", "N_DELA", "N_RAMPUR"),
    ("seg_12", "Chowk Bazaar – Kutchery Rd", "N_CHOWK", "N_KUTCHERY"),
    ("seg_13", "Kutchery – Izatnagar Rd", "N_KUTCHERY", "N_IZAT"),
    ("seg_14", "Izatnagar – Cantonment Rd", "N_IZAT", "N_CANT"),
    ("seg_15", "Cantonment – Badaun Rd", "N_CANT", "N_BADAUN"),
    ("seg_16", "Kutchery – Cantonment Bypass", "N_KUTCHERY", "N_CANT"),
    ("seg_17", "Chowk Bazaar – Izatnagar Link", "N_CHOWK", "N_IZAT"),
    ("seg_18", "Civil Lines – Kutchery Direct", "N_CIVIL", "N_KUTCHERY"),
    ("seg_19", "Shyamganj – Subhash Nagar Link", "N_SHYAM", "N_SUBHASH"),
    ("seg_20", "Izatnagar – Badaun Outer Ring", "N_IZAT", "N_BADAUN"),
]


def _build_segments_with_distances():
    segments = []
    for seg_id, name, u, v in BASE_SEGMENTS:
        nu, nv = NODES[u], NODES[v]
        dist = round(haversine_km(nu["lat"], nu["lng"], nv["lat"], nv["lng"]), 3)
        segments.append({
            "id": seg_id,
            "name": name,
            "from_node": u,
            "to_node": v,
            "distance_km": max(dist, 0.2),
            "condition": "Clear",
        })
    return segments


DEFAULT_SEGMENTS = _build_segments_with_distances()


def nearest_node(lat, lng):
    """Find the closest graph node ID to the given (lat, lng) coordinate."""
    best_id = None
    best_dist = float("inf")
    for nid, info in NODES.items():
        d = haversine_km(lat, lng, info["lat"], info["lng"])
        if d < best_dist:
            best_dist = d
            best_id = nid
    return best_id, best_dist


def _build_adjacency(segment_conditions=None):
    """Build adjacency list respecting Clear, Congested, and Blocked states."""
    cond_map = segment_conditions or {}
    adj = {nid: [] for nid in NODES}

    for seg in DEFAULT_SEGMENTS:
        cond = cond_map.get(seg["id"], seg["condition"])
        if cond == "Blocked":
            # Blocked segments are removed from the graph altogether (Section 5.6)
            continue

        dist = seg["distance_km"]
        if cond == "Congested":
            weight = dist * CONGESTED_PENALTY
            speed = SPEED_BY_CONDITION["Congested"]
        else:
            weight = dist
            speed = SPEED_BY_CONDITION["Clear"]

        u, v = seg["from_node"], seg["to_node"]
        adj[u].append((v, weight, dist, speed, seg["id"], cond))
        adj[v].append((u, weight, dist, speed, seg["id"], cond))

    return adj


def dijkstra(start_node, end_node, segment_conditions=None):
    """
    Run Dijkstra's shortest-path algorithm between start_node and end_node.
    Returns dict with path_nodes, segments_used, distance_km, eta_minutes, reachable.
    """
    if start_node == end_node:
        return {
            "path_nodes": [start_node],
            "segments_used": [],
            "distance_km": 0.0,
            "eta_minutes": 0.0,
            "reachable": True,
        }

    adj = _build_adjacency(segment_conditions)
    dist_cost = {nid: float("inf") for nid in NODES}
    dist_cost[start_node] = 0.0
    prev = {}
    pq = [(0.0, start_node)]
    visited = set()

    while pq:
        curr_cost, u = heapq.heappop(pq)
        if u in visited:
            continue
        visited.add(u)

        if u == end_node:
            break

        for v, weight, seg_dist, seg_speed, seg_id, _cond in adj[u]:
            if v in visited:
                continue
            new_cost = curr_cost + weight
            if new_cost < dist_cost[v]:
                dist_cost[v] = new_cost
                prev[v] = (u, seg_id, seg_dist, seg_speed)
                heapq.heappush(pq, (new_cost, v))

    if end_node not in prev:
        return {
            "path_nodes": [],
            "segments_used": [],
            "distance_km": 0.0,
            "eta_minutes": 0.0,
            "reachable": False,
        }

    path_nodes = []
    segments_used = []
    total_km = 0.0
    total_hours = 0.0

    curr = end_node
    while curr != start_node:
        path_nodes.append(curr)
        p_node, seg_id, seg_dist, seg_speed = prev[curr]
        segments_used.append(seg_id)
        total_km += seg_dist
        total_hours += seg_dist / max(seg_speed, 1.0)
        curr = p_node
    path_nodes.append(start_node)

    path_nodes.reverse()
    segments_used.reverse()

    return {
        "path_nodes": path_nodes,
        "segments_used": segments_used,
        "distance_km": round(total_km, 2),
        "eta_minutes": round(total_hours * 60.0, 1),
        "reachable": True,
    }


def compute_route(from_lat, from_lng, to_lat, to_lng, segment_conditions=None):
    """
    Compute full coordinate route & ETA from (from_lat, from_lng) to (to_lat, to_lng)
    using Dijkstra's algorithm on the road graph.
    """
    from_lat = float(from_lat)
    from_lng = float(from_lng)
    to_lat = float(to_lat)
    to_lng = float(to_lng)

    start_node, start_snap_km = nearest_node(from_lat, from_lng)
    end_node, end_snap_km = nearest_node(to_lat, to_lng)

    res = dijkstra(start_node, end_node, segment_conditions)

    if not res["reachable"]:
        direct_km = round(haversine_km(from_lat, from_lng, to_lat, to_lng), 2)
        eta_min = round((direct_km / SPEED_BY_CONDITION["Congested"]) * 60.0, 1)
        return {
            "coords": [[from_lat, from_lng], [to_lat, to_lng]],
            "path_nodes": [],
            "segments_used": [],
            "distance_km": direct_km,
            "eta_minutes": max(eta_min, 1.0),
            "average_speed_kmh": SPEED_BY_CONDITION["Congested"],
            "reachable": False,
        }

    coords = [[from_lat, from_lng]]
    for nid in res["path_nodes"]:
        node = NODES[nid]
        pt = [node["lat"], node["lng"]]
        if coords[-1] != pt:
            coords.append(pt)
    if coords[-1] != [to_lat, to_lng]:
        coords.append([to_lat, to_lng])

    total_km = round(res["distance_km"] + start_snap_km + end_snap_km, 2)
    snap_minutes = ((start_snap_km + end_snap_km) / SPEED_BY_CONDITION["Clear"]) * 60.0
    total_eta_min = round(max(res["eta_minutes"] + snap_minutes, 1.0), 1)
    avg_speed = round(total_km / (total_eta_min / 60.0), 1) if total_eta_min > 0 else 40.0

    return {
        "coords": coords,
        "path_nodes": res["path_nodes"],
        "segments_used": res["segments_used"],
        "distance_km": total_km,
        "eta_minutes": total_eta_min,
        "average_speed_kmh": avg_speed,
        "reachable": True,
    }


def get_graph_segments(segment_conditions=None):
    """Return all road segments with geometry coordinates and current condition."""
    cond_map = segment_conditions or {}
    result = []
    for seg in DEFAULT_SEGMENTS:
        u = NODES[seg["from_node"]]
        v = NODES[seg["to_node"]]
        result.append({
            "id": seg["id"],
            "name": seg["name"],
            "from_node": seg["from_node"],
            "to_node": seg["to_node"],
            "distance_km": seg["distance_km"],
            "condition": cond_map.get(seg["id"], seg["condition"]),
            "coords": [[u["lat"], u["lng"]], [v["lat"], v["lng"]]],
        })
    return result
