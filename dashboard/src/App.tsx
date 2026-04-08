import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/rooms" replace />} />
        <Route path="/rooms" element={<div>Rooms</div>} />
        <Route path="/escalations" element={<div>Escalations</div>} />
        <Route path="/history" element={<div>History</div>} />
      </Routes>
    </BrowserRouter>
  );
}
