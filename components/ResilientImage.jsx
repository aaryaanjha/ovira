"use client";

import { useState } from "react";

export default function ResilientImage({ src, alt = "", loading = "lazy", fetchPriority = "auto", width, height, srcSet, sizes }) {
  const [failedSrc, setFailedSrc] = useState("");
  if (!src || failedSrc === src) return null;
  return <img src={src} srcSet={srcSet} sizes={sizes} alt={alt} width={width} height={height} loading={loading} decoding="async" fetchPriority={fetchPriority} onError={() => setFailedSrc(src)} />;
}
