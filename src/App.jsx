
import React, { useEffect, useMemo, useRef, useState } from "react";

const initialData = {
  puncionesVasc: "Vía venosa periférica",
  puncionesVascDetalle: "",
  diagnostico: "",
  procedimiento: "",
  posicionTipo: "Decúbito dorsal",
  posicionDetalle: "",
  ingresoSala: "08:00",
  anestesiaComienza: "08:02",
  opComienza: "08:05",
  finOperacion: "09:40",
  finAnestesia: "09:45",
  salidaQuirofano: "09:50",
  observaciones: "",
};

const toolDefs = {
  spo2: { label: "StO2", symbol: "–" },
  fc: { label: "FC", symbol: "•" },
  ta: { label: "TA", symbol: "↕" },
  co2: { label: "CO2", symbol: "▲" },
  bis: { label: "BIS", symbol: "~" },
  pam: { label: "PAM", symbol: "x" },
};
const toolOrder = ["spo2", "fc", "ta", "co2", "bis", "pam"];
const spo2Map = [
  { pct: "100 %", value: 220 },
  { pct: "98 %", value: 210 },
  { pct: "95 %", value: 200 },
  { pct: "93 %", value: 190 },
  { pct: "90 %", value: 180 },
  { pct: "85 %", value: 160 },
  { pct: "80 %", value: 140 },
  { pct: "75 %", value: 120 },
  { pct: "60 %", value: 100 },
  { pct: "50 %", value: 80 },
  { pct: "40 %", value: 60 },
  { pct: "30 %", value: 40 },
];
const valueTicks = [230,220,210,200,190,180,170,160,150,140,130,120,110,100,90,80,70,60,50,40,30,20,10];

function timeToMin(t) {
  if (!t || !/^\d{2}:\d{2}$/.test(t)) return null;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
function fmt(min) {
  const h = String(Math.floor(min / 60)).padStart(2, "0");
  const m = String(min % 60).padStart(2, "0");
  return `${h}:${m}`;
}
function buildTimeSlots(start, end) {
  const s = timeToMin(start) ?? 480;
  const e = Math.max(timeToMin(end) ?? s + 120, s + 60);
  const slots = [];
  for (let t = s; t <= e; t += 5) slots.push(t);
  return slots;
}

function Field({ label, children }) {
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <label style={{ fontSize: 14, fontWeight: 700, color: "#334155" }}>{label}</label>
      {children}
    </div>
  );
}
function Input({ value, onChange, type = "text" }) {
  return <input type={type} value={value} onChange={onChange} style={{ width: "100%", padding: "11px 12px", border: "1px solid #cbd5e1", borderRadius: 14, fontSize: 15, background: "#fff" }} />;
}
function Textarea({ value, onChange, rows = 6 }) {
  return <textarea rows={rows} value={value} onChange={onChange} style={{ width: "100%", padding: "11px 12px", border: "1px solid #cbd5e1", borderRadius: 14, fontSize: 15, background: "#fff", resize: "vertical" }} />;
}
function Select({ value, onChange, options }) {
  return <select value={value} onChange={onChange} style={{ width: "100%", padding: "11px 12px", border: "1px solid #cbd5e1", borderRadius: 14, fontSize: 15, background: "#fff" }}>{options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}</select>;
}
function Btn({ children, onClick, active = false }) {
  return <button type="button" onClick={onClick} style={{ border: "1px solid " + (active ? "#0f172a" : "#cbd5e1"), background: active ? "#0f172a" : "#fff", color: active ? "#fff" : "#0f172a", padding: "10px 14px", borderRadius: 16, cursor: "pointer", fontWeight: 700 }}>{children}</button>;
}

function MonitoringChart({ data, chartState, setChartState }) {
  const shellRef = useRef(null);
  const viewportRef = useRef(null);
  const canvasRef = useRef(null);
  const drawRef = useRef(() => {});
  const [activeTool, setActiveTool] = useState("ta");
  const [dragStart, setDragStart] = useState(null);
  const [preview, setPreview] = useState(null);
  const [editing, setEditing] = useState(null);
  const [eraseMode, setEraseMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const slots = useMemo(() => buildTimeSlots(data.ingresoSala, data.salidaQuirofano), [data.ingresoSala, data.salidaQuirofano]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onResize = () => drawRef.current();
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  const getMetrics = () => {
    const host = viewportRef.current;
    const viewportW = window.innerWidth || 1280;
    const viewportH = window.innerHeight || 720;
    const controlsW = isFullscreen ? 118 : 100;
    const width = host ? Math.max(host.clientWidth - 4, isFullscreen ? viewportW - controlsW - 40 : 1040) : Math.max(isFullscreen ? viewportW - controlsW - 40 : 1040, 1040);
    const satColW = 82;
    const leftNumColW = 60;
    const rightNumColW = 72;
    const graphX = satColW + leftNumColW;
    const marginTop = 58;
    const bottomPad = 10;
    const totalCols = Math.max(slots.length, 25);
    const colW = isFullscreen ? 46 : 34;
    const graphW = totalCols * colW;
    const graphH = isFullscreen ? Math.max((viewportH - 150) - marginTop - bottomPad, 420) : 560;
    const totalW = graphX + graphW + rightNumColW + 8;
    const totalH = marginTop + graphH + bottomPad;
    const xForSlot = (index) => graphX + colW * index + colW / 2;
    const yForValue = (v) => marginTop + ((230 - v) / 220) * graphH;
    return { width, totalW, totalH, satColW, leftNumColW, rightNumColW, graphX, graphW, graphH, colW, marginTop, xForSlot, yForValue };
  };

  const drawTooltip = (ctx, text, x, y) => {
    ctx.font = "bold 15px Arial";
    const w = ctx.measureText(text).width + 22;
    const bx = Math.max(8, Math.min(x + 14, getMetrics().totalW - w - 8));
    const by = Math.max(8, y - 36);
    ctx.fillStyle = "#111827";
    ctx.fillRect(bx, by, w, 30);
    ctx.fillStyle = "#fff";
    ctx.fillText(text, bx + 11, by + 20);
  };

  const drawTaLine = (ctx, x, topValue, bottomValue, color = "#dc2626") => {
    const m = getMetrics();
    const yTop = m.yForValue(topValue);
    const yBottom = m.yForValue(bottomValue);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x, yTop);
    ctx.lineTo(x, yBottom);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, yTop - 8);
    ctx.lineTo(x - 5, yTop + 2);
    ctx.lineTo(x + 5, yTop + 2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, yBottom + 8);
    ctx.lineTo(x - 5, yBottom - 2);
    ctx.lineTo(x + 5, yBottom - 2);
    ctx.closePath();
    ctx.fill();
  };

  const drawEverything = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    const m = getMetrics();

    canvas.width = m.totalW * ratio;
    canvas.height = m.totalH * ratio;
    canvas.style.width = `${m.totalW}px`;
    canvas.style.height = `${m.totalH}px`;

    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, m.totalW, m.totalH);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, m.totalW, m.totalH);

    ctx.fillStyle = "#6b7280";
    ctx.font = isFullscreen ? "14px Arial" : "13px Arial";
    slots.forEach((t, i) => ctx.fillText(fmt(t), m.xForSlot(i) - 18, 26));

    ctx.fillStyle = "#2563eb";
    ctx.font = isFullscreen ? "bold 38px Arial" : "bold 34px Arial";
    [
      { time: data.anestesiaComienza, mark: "[" },
      { time: data.opComienza, mark: "(" },
      { time: data.finOperacion, mark: ")" },
      { time: data.finAnestesia, mark: "]" },
    ].forEach(({ time, mark }) => {
      const tm = timeToMin(time);
      if (tm == null) return;
      const idx = slots.findIndex((s) => tm >= s && tm < s + 5);
      if (idx >= 0) ctx.fillText(mark, m.xForSlot(idx) - 9, 22);
    });

    ctx.fillStyle = "#efefef";
    ctx.fillRect(0, m.marginTop, m.satColW, m.graphH);
    ctx.fillStyle = "#d9d9d9";
    ctx.fillRect(m.satColW, m.marginTop, m.leftNumColW, m.graphH);
    ctx.fillRect(m.graphX + m.graphW, m.marginTop, m.rightNumColW, m.graphH);

    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(0, m.marginTop, m.satColW + m.leftNumColW + m.graphW + m.rightNumColW, m.graphH);
    ctx.beginPath();
    ctx.moveTo(m.satColW, m.marginTop);
    ctx.lineTo(m.satColW, m.marginTop + m.graphH);
    ctx.moveTo(m.graphX, m.marginTop);
    ctx.lineTo(m.graphX, m.marginTop + m.graphH);
    ctx.moveTo(m.graphX + m.graphW, m.marginTop);
    ctx.lineTo(m.graphX + m.graphW, m.marginTop + m.graphH);
    ctx.stroke();

    valueTicks.forEach((v) => {
      const y = m.yForValue(v);
      const isMajor = v % 20 === 0 || v === 230 || v === 10;
      ctx.strokeStyle = isMajor ? "#666" : "#8d8d8d";
      ctx.lineWidth = isMajor ? 1.3 : 0.9;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(m.graphX + m.graphW + m.rightNumColW, y);
      ctx.stroke();

      ctx.fillStyle = "#1f2937";
      ctx.font = isFullscreen ? "bold 14px Arial" : "bold 13px Arial";
      ctx.fillText(String(v), m.satColW + 16, y - 4);
      ctx.fillText(String(v), m.graphX + m.graphW + 18, y - 4);
    });

    ctx.fillStyle = "#1f2937";
    ctx.font = "bold 14px Arial";
    ctx.fillText("Sat. O₂", 14, m.marginTop - 12);
    spo2Map.forEach(({ pct, value }) => {
      const y = m.yForValue(value);
      ctx.fillStyle = "#6b4b28";
      ctx.font = isFullscreen ? "bold 14px Arial" : "bold 13px Arial";
      ctx.fillText(pct, 20, y - 4);
    });

    for (let i = 0; i <= slots.length; i++) {
      const x = m.graphX + i * m.colW;
      const minute = i < slots.length ? slots[i] % 60 : 0;
      const isStrong = minute === 0 || minute === 30;
      const isMedium = minute % 15 === 0;
      ctx.strokeStyle = isStrong ? "#666" : isMedium ? "#777" : "#9a9a9a";
      ctx.lineWidth = isStrong ? 1.8 : isMedium ? 1.2 : 0.8;
      ctx.beginPath();
      ctx.moveTo(x, m.marginTop);
      ctx.lineTo(x, m.marginTop + m.graphH);
      ctx.stroke();
    }

    chartState.items.forEach((item, idx) => {
      const x = m.xForSlot(item.slotIndex);
      const color = editing && editing.index === idx ? "#2563eb" : item.type === "ta" ? "#dc2626" : "#111827";
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      if (item.type === "ta") {
        drawTaLine(ctx, x, item.topValue, item.bottomValue, color);
        if (editing && editing.index === idx) {
          ctx.beginPath(); ctx.arc(x, m.yForValue(item.topValue), 5, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(x, m.yForValue(item.bottomValue), 5, 0, Math.PI * 2); ctx.fill();
        }
      } else if (item.type === "fc") {
        ctx.beginPath(); ctx.arc(x, m.yForValue(item.value), 5, 0, Math.PI * 2); ctx.fill();
      } else if (item.type === "spo2") {
        const y = m.yForValue(item.value);
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(x - 10, y); ctx.lineTo(x + 10, y); ctx.stroke();
      } else if (item.type === "co2") {
        ctx.font = "bold 22px Arial"; ctx.fillText("▲", x - 7, m.yForValue(item.value) + 7);
      } else if (item.type === "bis") {
        ctx.font = "bold 22px Arial"; ctx.fillText("~", x - 7, m.yForValue(item.value) + 7);
      } else if (item.type === "pam") {
        ctx.font = "bold 20px Arial"; ctx.fillText("x", x - 5, m.yForValue(item.value) + 7);
      }
    });

    if (dragStart && activeTool === "ta" && preview) {
      const x = m.xForSlot(dragStart.slotIndex);
      const topVal = Math.max(dragStart.value, preview.value);
      const bottomVal = Math.min(dragStart.value, preview.value);
      drawTaLine(ctx, x, topVal, bottomVal, "#2563eb");
      drawTooltip(ctx, `${topVal} / ${bottomVal}`, preview.x, preview.y);
    } else if (preview) {
      drawTooltip(ctx, String(preview.value), preview.x, preview.y);
    } else if (editing) {
      drawTooltip(ctx, String(editing.value), editing.x, editing.y);
    }

    const salidaMin = timeToMin(data.salidaQuirofano);
    if (salidaMin != null) {
      const rawIdx = slots.findIndex((s) => salidaMin >= s && salidaMin < s + 5);
      const idx = rawIdx >= 0 ? rawIdx : slots.length - 1;
      const x = m.xForSlot(idx);
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, m.marginTop);
      ctx.lineTo(Math.min(x + 34, m.graphX + m.graphW), m.marginTop + m.graphH);
      ctx.stroke();
    }
  };

  drawRef.current = drawEverything;
  useEffect(() => { drawEverything(); }, [chartState, activeTool, preview, editing, eraseMode, isFullscreen, data, slots]);

  const getHit = (clientX, clientY) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const ratioX = canvas.width / rect.width;
    const ratioY = canvas.height / rect.height;
    const x = ((clientX - rect.left) * ratioX) / (window.devicePixelRatio || 1);
    const y = ((clientY - rect.top) * ratioY) / (window.devicePixelRatio || 1);
    const m = getMetrics();
    if (x >= m.graphX && x <= m.graphX + m.graphW && y >= m.marginTop && y <= m.marginTop + m.graphH) {
      const slotIndex = Math.max(0, Math.min(slots.length - 1, Math.floor((x - m.graphX) / m.colW)));
      const value = Math.max(10, Math.min(230, Math.round(230 - ((y - m.marginTop) / m.graphH) * 220)));
      for (let i = 0; i < chartState.items.length; i++) {
        const item = chartState.items[i];
        if (item.type !== "ta") continue;
        const itemX = m.xForSlot(item.slotIndex);
        if (Math.abs(itemX - x) > 12) continue;
        const topY = m.yForValue(item.topValue);
        const bottomY = m.yForValue(item.bottomValue);
        if (Math.abs(topY - y) < 12) return { kind: "edit-ta", index: i, handle: "top", value: item.topValue, x, y };
        if (Math.abs(bottomY - y) < 12) return { kind: "edit-ta", index: i, handle: "bottom", value: item.bottomValue, x, y };
      }
      return { kind: "graph", slotIndex, value, x, y };
    }
    return null;
  };

  const removeNearest = (slotIndex, value) => {
    if (!chartState.items.length) return;
    let best = -1;
    let bestScore = Infinity;
    chartState.items.forEach((item, i) => {
      const center = item.type === "ta" ? (item.topValue + item.bottomValue) / 2 : item.value;
      const score = Math.abs(item.slotIndex - slotIndex) * 35 + Math.abs(center - value);
      if (score < bestScore) { bestScore = score; best = i; }
    });
    if (best >= 0 && bestScore < 70) setChartState((prev) => ({ ...prev, items: prev.items.filter((_, i) => i !== best) }));
  };

  const onPointerDown = (e) => {
    const h = getHit(e.clientX, e.clientY);
    if (!h) return;
    if (h.kind === "edit-ta") { setEditing(h); return; }
    setPreview(h);
    if (eraseMode) { removeNearest(h.slotIndex, h.value); setPreview(null); return; }
    if (activeTool === "ta") setDragStart({ slotIndex: h.slotIndex, value: h.value });
  };
  const onPointerMove = (e) => {
    const h = getHit(e.clientX, e.clientY);
    if (!h) return;
    if (editing) {
      setEditing((prev) => prev ? { ...prev, value: h.value, x: h.x, y: h.y } : prev);
      setChartState((prev) => ({
        ...prev,
        items: prev.items.map((item, i) => {
          if (i !== editing.index || item.type !== "ta") return item;
          return editing.handle === "top" ? { ...item, topValue: Math.max(h.value, item.bottomValue + 1) } : { ...item, bottomValue: Math.min(h.value, item.topValue - 1) };
        }),
      }));
      return;
    }
    setPreview(h);
  };
  const finishPointer = () => {
    if (editing) { setEditing(null); setPreview(null); return; }
    if (preview && !dragStart && activeTool !== "ta" && !eraseMode) {
      setChartState((prev) => ({ ...prev, items: [...prev.items, { type: activeTool, slotIndex: preview.slotIndex, value: preview.value }] }));
      setPreview(null); return;
    }
    if (dragStart && preview && activeTool === "ta") {
      setChartState((prev) => ({ ...prev, items: [...prev.items, { type: "ta", slotIndex: dragStart.slotIndex, topValue: Math.max(dragStart.value, preview.value), bottomValue: Math.min(dragStart.value, preview.value) }] }));
    }
    setDragStart(null); setPreview(null);
  };

  const toggleFullscreen = async () => {
    if (!shellRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await shellRef.current.requestFullscreen();
        try { await screen.orientation?.lock?.("landscape"); } catch {}
      } else {
        await document.exitFullscreen();
      }
    } catch {}
  };

  return (
    <div ref={shellRef} style={isFullscreen ? { position: "fixed", inset: 0, zIndex: 50, background: "#fff", padding: 12, display: "grid", gridTemplateRows: "auto 1fr", gap: 12 } : { display: "grid", gap: 16 }}>
      <div style={{ position: "sticky", top: 0, zIndex: 10, border: "1px solid #cbd5e1", background: "rgba(255,255,255,.95)", padding: 12, borderRadius: 18 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Btn onClick={toggleFullscreen}>{isFullscreen ? "Salir pantalla completa" : "Pantalla completa"}</Btn>
          <Btn onClick={() => setChartState((prev) => ({ ...prev, items: prev.items.slice(0, -1) }))}>Borrar último</Btn>
          <Btn active={eraseMode} onClick={() => setEraseMode((v) => !v)}>Modo borrar</Btn>
          <Btn onClick={() => setChartState({ items: [] })}>Limpiar gráfico</Btn>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "96px 1fr", alignItems: "stretch", gap: 12, minHeight: isFullscreen ? "0" : undefined }}>
        <div style={{ display: "grid", gap: 8, alignContent: "start", position: "sticky", top: isFullscreen ? 82 : 0, height: "fit-content" }}>
          {toolOrder.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => { setActiveTool(k); setEraseMode(false); }}
              style={{
                width: "100%", borderRadius: 18, border: "1px solid " + (activeTool === k ? "#0ea5e9" : "#e2e8f0"),
                padding: 12, textAlign: "left", background: activeTool === k ? "#e0f2fe" : "#fff",
                boxShadow: "0 1px 3px rgba(0,0,0,.06)", cursor: "pointer",
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 700, color: "#1e293b" }}>{toolDefs[k].label}</div>
              <div style={{ marginTop: 8, textAlign: "center", fontSize: 30, fontWeight: 700, lineHeight: 1, color: "#0f172a" }}>{toolDefs[k].symbol}</div>
            </button>
          ))}
        </div>

        <div
          ref={viewportRef}
          style={{
            minHeight: isFullscreen ? "calc(100vh - 150px)" : 580,
            maxHeight: isFullscreen ? "calc(100vh - 150px)" : 580,
            overflow: "auto",
            borderRadius: 24,
            border: "1px solid #cbd5e1",
            background: "#fff",
            padding: 8,
            boxShadow: "0 1px 3px rgba(0,0,0,.08)",
          }}
        >
          <canvas
            ref={canvasRef}
            style={{ touchAction: "none", borderRadius: 16, background: "#fff", display: "block" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={finishPointer}
            onPointerLeave={finishPointer}
          />
        </div>
      </div>

      <div style={{ fontSize: 14, color: "#475569" }}>
        Fullscreen con grilla desplazable y botones fijos. La grilla mantiene escala estable y ahora podés moverte horizontal y verticalmente sin deformar los ejes.
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState("cirugia");
  const [data, setData] = useState(initialData);
  const [chartState, setChartState] = useState({ items: [] });

  useEffect(() => {
    const raw = localStorage.getItem("foja-grafica-v10");
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (parsed.data) setData(parsed.data);
      if (parsed.chartState) setChartState(parsed.chartState);
    } catch {}
  }, []);

  const save = () => {
    localStorage.setItem("foja-grafica-v10", JSON.stringify({ data, chartState }));
    alert("Borrador guardado.");
  };
  const set = (k, v) => setData((p) => ({ ...p, [k]: v }));

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", padding: 12 }}>
      <div style={{ maxWidth: 1280, margin: "0 auto", display: "grid", gap: 16 }}>
        <div style={{ background: "#fff", borderRadius: 28, padding: 18, boxShadow: "0 8px 24px rgba(15,23,42,.08)" }}>
          <div style={{ display: "flex", gap: 16, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 28, fontWeight: 700 }}>Foja anestésica móvil — v10</div>
              <div style={{ marginTop: 4, fontSize: 14, color: "#475569" }}>Fullscreen con grilla desplazable, botones fijos y eje vertical rehecho.</div>
            </div>
            <Btn onClick={save}>Guardar</Btn>
          </div>
        </div>

        <div style={{ background: "#fff", borderRadius: 24, padding: 10, boxShadow: "0 4px 14px rgba(15,23,42,.06)", overflow: "auto" }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn active={tab === "cirugia"} onClick={() => setTab("cirugia")}>Cirugía</Btn>
            <Btn active={tab === "monitoreo"} onClick={() => setTab("monitoreo")}>Monitoreo</Btn>
          </div>
        </div>

        {tab === "cirugia" && (
          <div style={{ background: "#fff", borderRadius: 28, padding: 18, boxShadow: "0 8px 24px rgba(15,23,42,.06)", display: "grid", gap: 18 }}>
            <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))" }}>
              <Field label="Punciones vasc."><Select value={data.puncionesVasc} onChange={(e) => set("puncionesVasc", e.target.value)} options={["Vía venosa periférica", "Vía central", "Vía periférica y central"]} /></Field>
              <Field label="Detalle punciones"><Input value={data.puncionesVascDetalle} onChange={(e) => set("puncionesVascDetalle", e.target.value)} /></Field>
              <Field label="Diagnóstico"><Input value={data.diagnostico} onChange={(e) => set("diagnostico", e.target.value)} /></Field>
              <Field label="Procedimientos"><Input value={data.procedimiento} onChange={(e) => set("procedimiento", e.target.value)} /></Field>
              <Field label="Posición"><Select value={data.posicionTipo} onChange={(e) => set("posicionTipo", e.target.value)} options={["Decúbito dorsal","Decúbito ventral","Decúbito lateral der.","Decúbito lateral izq.","Silla de playa","Posición de litotomía","Posición ginecológica","Otras"]} /></Field>
              <Field label="Detalle posición"><Input value={data.posicionDetalle} onChange={(e) => set("posicionDetalle", e.target.value)} /></Field>
            </div>
            <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
              <Field label="Ingreso a quirófano"><Input type="time" value={data.ingresoSala} onChange={(e) => set("ingresoSala", e.target.value)} /></Field>
              <Field label="Inicio de anestesia"><Input type="time" value={data.anestesiaComienza} onChange={(e) => set("anestesiaComienza", e.target.value)} /></Field>
              <Field label="Inicio de operación"><Input type="time" value={data.opComienza} onChange={(e) => set("opComienza", e.target.value)} /></Field>
              <Field label="Fin de operación"><Input type="time" value={data.finOperacion} onChange={(e) => set("finOperacion", e.target.value)} /></Field>
              <Field label="Fin de anestesia"><Input type="time" value={data.finAnestesia} onChange={(e) => set("finAnestesia", e.target.value)} /></Field>
              <Field label="Salida de quirófano"><Input type="time" value={data.salidaQuirofano} onChange={(e) => set("salidaQuirofano", e.target.value)} /></Field>
            </div>
            <Field label="Observaciones"><Textarea rows={8} value={data.observaciones} onChange={(e) => set("observaciones", e.target.value)} /></Field>
          </div>
        )}

        {tab === "monitoreo" && (
          <div style={{ background: "#fff", borderRadius: 28, padding: 18, boxShadow: "0 8px 24px rgba(15,23,42,.06)" }}>
            <MonitoringChart data={data} chartState={chartState} setChartState={setChartState} />
          </div>
        )}
      </div>
    </div>
  );
}
