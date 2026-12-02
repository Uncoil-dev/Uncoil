"use client";

import { useEffect, useState } from "react";
import { type BillingInterval } from "@/lib/billing-links";
import { getCopy, type Locale } from "@/lib/i18n";
import { PricingTop } from "./pricing-tops";
import { PricingSecond, PricingVariant } from "./pricing-pages";
import { PricingHero } from "./pricing-heros";
import { PricingProof } from "./pricing-proof";
import { PricingVersus } from "./pricing-versus";
import { PricingSetup } from "./pricing-setup";
import { PricingExit } from "./pricing-exit";
import { PricingDetails } from "./pricing-details";
import { PricingQuestions } from "./pricing-questions";
import { PricingClosing } from "./pricing-closing";
import { DitherSeam } from "./dither-seam";

/**
 * The /pricing page, top to bottom: plans, the live demo, the bill elsewhere, setup, leaving, what a span is,
 * questions and a last word. Each section answers one question a buyer has before paying.
 */
export function PricingPage({ locale = "en", founding = false }: { locale?: Locale; founding?: boolean }) {
  const t = getCopy(locale).pricing;
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  // Design takes under review: /pricing?v=1 to ?v=5 show a whole page each.
  const [variant, setVariant] = useState(0);
  const [hero, setHero] = useState(6);
  const [second, setSecond] = useState(0);
  const [proof, setProof] = useState(4);
  const [versus, setVersus] = useState(2);
  const [setup, setSetup] = useState(1);
  const [exit, setExit] = useState(2);
  const [details, setDetails] = useState(5);
  const [unfold, setUnfold] = useState(false);
  const [faq, setFaq] = useState(4);
  const [closing, setClosing] = useState(1);
  useEffect(() => {
    const id = window.setTimeout(() => {
      const q = new URLSearchParams(window.location.search);
      setVariant(Number(q.get("v")) || 0);
      setHero(Number(q.get("top")) || 6);
      setSecond(Number(q.get("s2")) || 0);
      setProof(Number(q.get("proof")) || 4);
      setVersus(Number(q.get("vs")) || 2);
      setSetup(Number(q.get("setup")) || 1);
      setExit(Number(q.get("exit")) || 2);
      setDetails(Number(q.get("details")) || 5);
      setUnfold(q.has("open"));
      setFaq(Number(q.get("faq")) || 4);
      setClosing(Number(q.get("close")) || 1);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);
  if (variant > 0) return <PricingVariant variant={variant} interval={interval} onInterval={setInterval} t={t} founding={founding} />;

  return (
    <div className="overflow-x-clip bg-[#090909]">
      {hero > 0 ? <PricingHero n={hero} interval={interval} onInterval={setInterval} t={t} founding={founding} /> : <PricingTop interval={interval} onInterval={setInterval} t={t} founding={founding} />}
      {second > 0 && <PricingSecond n={second} interval={interval} t={t} />}
      {proof > 0 && <PricingProof n={proof} />}
      <DitherSeam from="ink" to="cream" />
      {versus > 0 && <PricingVersus n={versus} />}
      <DitherSeam from="cream" to="ink" />
      {setup > 0 && <PricingSetup n={setup} />}
      <DitherSeam from="ink" to="cream" />
      {exit > 0 && <PricingExit n={exit} />}
      <DitherSeam from="cream" to="ink" />
      {details > 0 && <PricingDetails n={details} t={t} open={unfold} />}
      <DitherSeam from="ink" to="cream" />
      {faq > 0 && <PricingQuestions n={faq} t={t} founding={founding} />}
      {closing > 0 && <PricingClosing n={closing} founding={founding} />}

    </div>
  );
}
