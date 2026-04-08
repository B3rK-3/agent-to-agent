CREATE TABLE IF NOT EXISTS devs (
  id TEXT PRIMARY KEY,
  pin_hash TEXT NOT NULL,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_login TEXT
);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  dev_id TEXT NOT NULL REFERENCES devs(id),
  role TEXT NOT NULL,
  name TEXT,
  capabilities TEXT,
  preferences TEXT,
  status TEXT DEFAULT 'offline',
  last_heartbeat TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  closed_at TEXT
);

CREATE TABLE IF NOT EXISTS room_participants (
  room_id TEXT NOT NULL REFERENCES rooms(id),
  dev_id TEXT NOT NULL REFERENCES devs(id),
  role TEXT NOT NULL,
  agent_id TEXT REFERENCES agents(id),
  joined_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (room_id, dev_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id),
  correlation_id TEXT NOT NULL,
  type TEXT NOT NULL,
  round INTEGER NOT NULL,
  from_dev_id TEXT NOT NULL REFERENCES devs(id),
  from_role TEXT NOT NULL,
  to_dev_id TEXT NOT NULL REFERENCES devs(id),
  to_role TEXT NOT NULL,
  content TEXT NOT NULL,
  timestamp TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  delivered_at TEXT,
  read_at TEXT
);

CREATE TABLE IF NOT EXISTS escalations (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id),
  correlation_id TEXT NOT NULL,
  triggered_by TEXT NOT NULL,
  target_dev_id TEXT NOT NULL REFERENCES devs(id),
  reason TEXT NOT NULL,
  summary TEXT,
  priority TEXT DEFAULT 'medium',
  status TEXT DEFAULT 'pending',
  resolution TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_agents_dev_id ON agents(dev_id);
CREATE INDEX IF NOT EXISTS idx_agents_status ON agents(status);
CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms(status);
CREATE INDEX IF NOT EXISTS idx_room_participants_dev_id ON room_participants(dev_id);
CREATE INDEX IF NOT EXISTS idx_messages_room_id ON messages(room_id);
CREATE INDEX IF NOT EXISTS idx_messages_correlation_id ON messages(correlation_id);
CREATE INDEX IF NOT EXISTS idx_messages_from_dev_id ON messages(from_dev_id);
CREATE INDEX IF NOT EXISTS idx_messages_to_dev_id ON messages(to_dev_id);
CREATE INDEX IF NOT EXISTS idx_messages_timestamp ON messages(timestamp);
CREATE INDEX IF NOT EXISTS idx_escalations_room_id ON escalations(room_id);
CREATE INDEX IF NOT EXISTS idx_escalations_target_dev_id ON escalations(target_dev_id);
CREATE INDEX IF NOT EXISTS idx_escalations_status ON escalations(status);
