// The animated IVF cycle on the home page ("A better kind of care").
//
// It is one SVG drawn on a fixed 580 x 460 grid, so every part scales together and keeps its
// place on any screen size. The red ball is drawn last, so it is always on top and can never be
// hidden behind the centre badge or the labels. The ball travels the same ring as the six stage
// markers and each marker lights up as the ball passes it. Styles: "IVF cycle" block in
// app/handcrafted.css (class prefix "ivc-").

const CX = 290;
const CY = 230;
const RING = 150;

// Stages in order, clockwise from the top. labelX / labelY / anchor place each label outside the ring.
const stages = [
  { title: "Ovarian stimulation", label: "Stimulation" },
  { title: "Egg retrieval", label: "Egg retrieval" },
  { title: "Fertilisation", label: "Fertilisation" },
  { title: "Embryo development", label: "Embryo growth" },
  { title: "Embryo transfer", label: "Transfer" },
  { title: "Pregnancy test", label: "Pregnancy test" },
].map((stage, index) => {
  const angle = (index * 60 - 90) * (Math.PI / 180);
  const x = Math.round(CX + RING * Math.cos(angle));
  const y = Math.round(CY + RING * Math.sin(angle));
  const side = Math.abs(x - CX) < 5 ? "middle" : x > CX ? "start" : "end";
  return {
    ...stage, x, y,
    anchor: side,
    labelX: side === "middle" ? x : side === "start" ? x + 24 : x - 24,
    labelY: side === "middle" ? (y < CY ? y - 30 : y + 42) : y + 5,
  };
});

export default function IVFCycle() {
  return (
    <figure className="ivc">
      <svg viewBox="0 0 580 460" role="img" aria-labelledby="ivc-title ivc-desc">
        <title id="ivc-title">The six common stages of IVF</title>
        <desc id="ivc-desc">{stages.map((stage, index) => (index + 1) + ". " + stage.title).join(", ")}.</desc>
        <circle className="ivc-halo" cx={CX} cy={CY} r={RING + 52} />
        <circle className="ivc-track" cx={CX} cy={CY} r={RING} />
        <g className="ivc-centre">
          <circle cx={CX} cy={CY} r="70" />
          <image href="/assets/ovira-logo-192.webp" x={CX - 38} y={CY - 52} width="76" height="76" />
          <text x={CX} y={CY + 44} textAnchor="middle">OVIRA</text>
        </g>
        {stages.map((stage, index) => (
          <g className="ivc-stage" key={stage.title} style={{ "--i": index }}>
            <circle className="ivc-node" cx={stage.x} cy={stage.y} r="17" />
            <text className="ivc-num" x={stage.x} y={stage.y + 5} textAnchor="middle">{String(index + 1).padStart(2, "0")}</text>
            <text className="ivc-label" x={stage.labelX} y={stage.labelY} textAnchor={stage.anchor}>{stage.label}</text>
          </g>
        ))}
        {/* Drawn last so it always sits on top. It starts at the first stage (top of the ring). */}
        <g className="ivc-ball">
          <circle cx={CX} cy={CY - RING} r="15" className="ivc-ball-glow" />
          <circle cx={CX} cy={CY - RING} r="9" className="ivc-ball-dot" />
        </g>
      </svg>
    </figure>
  );
}
