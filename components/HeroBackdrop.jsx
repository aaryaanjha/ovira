"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

const INTERVAL = 6500;

// Bundled /assets images go through the Next image optimizer. Uploaded images (/media/…) redirect
// to external storage, which the optimizer rejects, so those are served as they are.
const optimizable = src => typeof src === "string" && src.startsWith("/assets/");

// Full-bleed, slowly cross-fading photos behind the home page hero. The pause button satisfies
// WCAG 2.2.2 (changing content longer than five seconds must be pausable). Photos keep changing
// for everyone: with "reduce motion" switched on (common on Windows and phones in power-saving
// mode) only the slow zoom is turned off in CSS, because a fade between photos is not motion.
// Class names use the "hx-" prefix so older slider rules cannot reach them.
export default function HeroBackdrop({ slides }) {
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = slides.length;

  const running = count > 1 && !paused;

  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setCurrent(index => (index + 1) % count), INTERVAL);
    return () => clearTimeout(timer);
  }, [running, current, count]);

  if (!count) return null;
  const active = slides[current];

  return <>
    <div className="hx-photos">
      {slides.map((slide, index) => <div key={slide.id || slide.image} className={"hx-photo" + (index === current ? " is-active" : "")}>
        {/* Only the visible photo is announced; the others are decorative copies until they show. */}
        <Image src={slide.image} alt={index === current ? slide.alt : ""} fill sizes="(max-width: 700px) 100vw, 70vw"
          unoptimized={!optimizable(slide.image)}
          loading={index === 0 ? "eager" : "lazy"} fetchPriority={index === 0 ? "high" : "auto"} />
      </div>)}
    </div>
    <div className="hx-photo-meta">
      <p className="hx-photo-caption">{active.caption}</p>
      {count > 1 && <div className="hx-photo-controls">
        <div className="hx-ticks" role="group" aria-label="Choose a photo">
          {slides.map((slide, index) => <button key={slide.id || slide.image} type="button"
            className={"hx-tick" + (index === current ? " is-active" : "")}
            aria-label={"Show photo " + (index + 1) + " of " + count} aria-current={index === current || undefined}
            onClick={() => setCurrent(index)}>
            <span key={index === current ? current + (running ? "-run" : "-stop") : "idle"}
              className={index === current && running ? "is-running" : ""} style={{ animationDuration: INTERVAL + "ms" }} />
          </button>)}
        </div>
        <button type="button" className="hx-pause" aria-pressed={paused}
          aria-label={paused ? "Play photo slideshow" : "Pause photo slideshow"} onClick={() => setPaused(value => !value)}>
          {paused
            ? <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path className="hx-fill" d="M7 5v10l8-5z" /></svg>
            : <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M7.5 5v10M12.5 5v10" /></svg>}
        </button>
      </div>}
    </div>
  </>;
}
