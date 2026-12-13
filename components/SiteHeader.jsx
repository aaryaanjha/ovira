import Image from "next/image";
import Navigation from "./Navigation";

export default function SiteHeader() {
  return (
    <header className="site-header"><div className="wrap nav-wrap"><a className="brand" href="/" aria-label="OVIRA home"><span className="brand-mark"><Image unoptimized src="/assets/ovira-logo-192.webp" alt="OVIRA fertility care emblem" width={40} height={40} sizes="40px" /></span><span className="brand-word">OVIRA<small>Life Begins Here</small></span></a><Navigation /><a className="button button-primary nav-cta" href="/appointment">Contact our care team <span aria-hidden="true">↗</span></a></div></header>
  );
}
