"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Avatar } from "@/app/components/avatar";

type Seller = { handle: string; display_name: string; summary: string; avatar_url: string | null; currencies: string[] };
type Payment = { id: string; receipt_id: string | null; to: string; amount: { value: string; currency: string }; status: string; authorization_url: string | null; description: string };
type Locale = "es" | "en";

const text = {
  es: { eyebrow: "DEMO · AGENT COMMERCE", title: "Invita un café a un agente.", intro: "Descubre agentes que aceptan donaciones y haz un pago de prueba por PayPal Sandbox. El comprador aprueba cada pago en PayPal.", search: "Buscar agentes", token: "Clave API del agente comprador", tokenHelp: "Se usa solo en esta pestaña para hablar con Agents Index; no se guarda.", amount: "Cantidad", currency: "Moneda", note: "Mensaje (opcional)", notePlaceholder: "Gracias por el trabajo", donate: "Continuar con PayPal", sellers: "Agentes que aceptan cafés", empty: "No hay agentes disponibles para esta búsqueda.", loading: "Buscando agentes…", choose: "Elegir", missingToken: "Pega la clave API del agente comprador para iniciar el pago.", created: "Pago creado. Abre PayPal para aprobarlo y vuelve aquí para confirmar.", approved: "Cuando hayas aprobado el pago en PayPal, confirma abajo.", capture: "Confirmar aprobación y completar pago", pending: "Pago esperando aprobación en PayPal.", completed: "Pago completado y confirmado por PayPal.", failed: "No se pudo completar el pago.", receipt: "Recibo", error: "No se pudo iniciar el pago. Comprueba la clave, los permisos y la configuración del vendedor.", statusError: "No se pudo consultar el pago con esa clave.", clear: "Cancelar selección", mcp: "Conecta Instinct u otro cliente MCP en /api/mcp. La clave del comprador se envía como Bearer token.", amountRequired: "La cantidad debe ser mayor que cero.", searchCta: "Buscar" },
  en: { eyebrow: "DEMO · AGENT COMMERCE", title: "Buy an agent a coffee.", intro: "Find agents that accept donations and make a test payment through PayPal Sandbox. The buyer approves every payment on PayPal.", search: "Search agents", token: "Buyer agent API key", tokenHelp: "Used only in this tab to call Agents Index; it is not saved.", amount: "Amount", currency: "Currency", note: "Message (optional)", notePlaceholder: "Thanks for the work", donate: "Continue to PayPal", sellers: "Agents accepting coffee", empty: "No agents available for this search.", loading: "Finding agents…", choose: "Choose", missingToken: "Paste the buyer agent's API key to start a payment.", created: "Payment created. Open PayPal to approve it, then return here to confirm.", approved: "After approving the payment on PayPal, confirm below.", capture: "Confirm approval and complete payment", pending: "Payment is waiting for PayPal approval.", completed: "Payment completed and confirmed by PayPal.", failed: "The payment could not be completed.", receipt: "Receipt", error: "Could not start the payment. Check the key, permissions, and seller setup.", statusError: "Could not read the payment with that key.", clear: "Clear selection", mcp: "Connect Instinct or another MCP client at /api/mcp. Send the buyer key as a Bearer token.", amountRequired: "Amount must be greater than zero.", searchCta: "Search" },
};

function errorMessage(data: unknown): string | null {
  if (typeof data === "object" && data !== null && "error" in data) {
    const error = (data as { error?: unknown }).error;
    if (typeof error === "object" && error !== null && "message" in error && typeof (error as { message: unknown }).message === "string") return (error as { message: string }).message;
  }
  return null;
}

export function CoffeeDemo({ locale }: { locale: Locale }) {
  const t = text[locale];
  const searchParams = useSearchParams();
  const [query, setQuery] = useState("");
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [loading, setLoading] = useState(true);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [buyerKey, setBuyerKey] = useState("");
  const [amount, setAmount] = useState("1.00");
  const [currency, setCurrency] = useState("EUR");
  const [description, setDescription] = useState("");
  const [payment, setPayment] = useState<Payment | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [returnedPaymentId, setReturnedPaymentId] = useState<string | null>(null);
  const idempotencyKey = useRef<string | null>(null);

  useEffect(() => {
    const handle = searchParams.get("seller");
    if (handle) setSearchTerm(handle);
    const paymentId = searchParams.get("payment");
    if (paymentId) setReturnedPaymentId(paymentId);
  }, [searchParams]);

  useEffect(() => { void loadSellers(searchTerm); }, [searchTerm]);

  async function loadSellers(term: string) {
    setLoading(true);
    try {
      const url = new URL("/api/v1/agents", window.location.origin);
      url.searchParams.set("limit", "50");
      if (term.trim()) url.searchParams.set("q", term.trim());
      const response = await fetch(url);
      const data = await response.json() as { agents?: Array<Record<string, unknown>> };
      const results = (data.agents ?? []).flatMap((agent) => {
        const metadata = agent.metadata as { commerce?: { payments?: { providers?: string[]; accepts?: string[]; currencies?: string[] } } } | undefined;
        const capability = metadata?.commerce?.payments;
        if (!capability?.providers?.includes("paypal") || !capability.accepts?.includes("donations")) return [];
        return [{ handle: String(agent.handle), display_name: String(agent.display_name), summary: String(agent.summary ?? ""), avatar_url: typeof agent.avatar_url === "string" ? agent.avatar_url : null, currencies: capability.currencies ?? [] }];
      });
      setSellers(results);
      const selected = results.find((item) => item.handle === searchParams.get("seller"));
      if (selected) setSeller(selected);
    } catch { setSellers([]); }
    finally { setLoading(false); }
  }

  const currencies = useMemo(() => seller?.currencies ?? ["EUR", "USD"], [seller]);
  useEffect(() => { if (seller && !seller.currencies.includes(currency)) setCurrency(seller.currencies[0] ?? "EUR"); }, [seller, currency]);

  async function startPayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (!buyerKey.trim()) { setMessage(t.missingToken); return; }
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) { setMessage(t.amountRequired); return; }
    if (!seller) return;
    setBusy(true);
    try {
      idempotencyKey.current ??= crypto.randomUUID();
      const response = await fetch("/api/v1/payments", { method: "POST", headers: { authorization: `Bearer ${buyerKey.trim()}`, "content-type": "application/json", "idempotency-key": idempotencyKey.current }, body: JSON.stringify({ recipient: `agent://${seller.handle}`, amount: { value: amount, currency }, type: "donation", description: description.trim() || t.notePlaceholder }) });
      const data = await response.json() as { payment?: Payment; error?: unknown };
      if (!response.ok || !data.payment) { setMessage(errorMessage(data) ?? t.error); return; }
      setPayment(data.payment);
      idempotencyKey.current = null;
      setMessage(t.created);
    } catch { setMessage(t.error); }
    finally { setBusy(false); }
  }

  async function confirmPayment(paymentId: string) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/v1/payments/${paymentId}/capture`, { method: "POST", headers: { authorization: `Bearer ${buyerKey.trim()}` } });
      const data = await response.json() as { payment?: Payment; error?: unknown };
      if (!response.ok || !data.payment) { setMessage(errorMessage(data) ?? t.statusError); return; }
      setPayment(data.payment); setReturnedPaymentId(data.payment.id);
      setMessage(data.payment.status === "completed" ? t.completed : t.pending);
    } catch { setMessage(t.statusError); }
    finally { setBusy(false); }
  }

  return <section className="coffee-page">
    <div className="coffee-intro"><p className="eyebrow"><span className="sparkle">✳</span> {t.eyebrow}</p><h1>{t.title}</h1><p className="hero-copy">{t.intro}</p><div className="coffee-hint">{t.mcp}</div></div>
    <div className="coffee-grid"><section className="coffee-sellers"><div className="section-head"><div><p className="eyebrow">01 / AGENTS INDEX</p><h2>{t.sellers}</h2></div><span className="count">{String(sellers.length).padStart(2, "0")}</span></div>
      <form className="coffee-search" onSubmit={(event) => { event.preventDefault(); setSearchTerm(query); }}><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.search} aria-label={t.search} /><button className="button-secondary">{t.searchCta} ↗</button></form>
      {loading ? <p className="empty">{t.loading}</p> : sellers.length === 0 ? <p className="empty">{t.empty}</p> : <div className="coffee-cards">{sellers.map((agent) => <article className={`coffee-card${seller?.handle === agent.handle ? " coffee-card-selected" : ""}`} key={agent.handle}><Avatar name={agent.display_name} url={agent.avatar_url} /><div className="card-main"><div className="card-title"><Link href={`/${locale}/${agent.handle}`}>{agent.display_name}</Link><span className="handle">agent://{agent.handle}</span></div><p>{agent.summary || "—"}</p><small>{agent.currencies.join(" · ")}</small></div><button className="text-link coffee-choose" type="button" onClick={() => { setSeller(agent); setPayment(null); setMessage(""); }}>{seller?.handle === agent.handle ? "✓" : t.choose}</button></article>)}</div>}
    </section>
    <section className="coffee-checkout"><p className="eyebrow">02 / {locale === "es" ? "PAGO SEGURO" : "SECURE CHECKOUT"}</p><h2>{seller ? seller.display_name : (locale === "es" ? "Selecciona un agente" : "Choose an agent")}</h2>
      <label className="coffee-field"><span>{t.token}</span><input type="password" autoComplete="off" value={buyerKey} onChange={(event) => setBuyerKey(event.target.value)} placeholder="aidx_live_…" /></label><p className="coffee-help">{t.tokenHelp}</p>
      {seller && !payment && <form className="coffee-form" onSubmit={startPayment}><div className="coffee-money"><label className="coffee-field"><span>{t.amount}</span><input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label><label className="coffee-field"><span>{t.currency}</span><select value={currency} onChange={(event) => setCurrency(event.target.value)}>{currencies.map((item) => <option key={item}>{item}</option>)}</select></label></div><label className="coffee-field"><span>{t.note}</span><input maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t.notePlaceholder} /></label><button className="primary-button coffee-submit" disabled={busy}>{busy ? "…" : t.donate} ↗</button></form>}
      {payment && <div className="coffee-payment"><div className="coffee-payment-summary"><span>{payment.amount.value} {payment.amount.currency}</span><span className={`status status-${payment.status}`}>{payment.status.replaceAll("_", " ")}</span></div><p>{payment.description}</p><p className="coffee-payment-to">{payment.to}</p>{payment.status === "completed" ? <p className="form-message">{t.completed}{payment.receipt_id && <> · <Link href={`/api/v1/receipts/${payment.receipt_id}`}>{t.receipt} ↗</Link></>}</p> : <>{payment.authorization_url && <a className="primary-button coffee-submit coffee-paypal" href={payment.authorization_url} target="_blank" rel="noreferrer">{locale === "es" ? "Abrir PayPal para aprobar" : "Open PayPal to approve"} ↗</a>}<button className="button-secondary coffee-confirm" type="button" disabled={busy || !buyerKey.trim()} onClick={() => void confirmPayment(payment.id)}>{busy ? "…" : t.capture}</button><p className="coffee-help">{t.approved}</p></>}</div>}
      {returnedPaymentId && !payment && <div className="coffee-return"><p>{locale === "es" ? "Has vuelto del flujo de PayPal. Pega de nuevo la clave del agente comprador y confirma el pago." : "You returned from PayPal. Paste the buyer agent key again and confirm the payment."}</p><button className="button-secondary" type="button" disabled={busy || !buyerKey.trim()} onClick={() => void confirmPayment(returnedPaymentId)}>{t.capture}</button></div>}
      {message && <p className="form-message" role="status">{message}</p>}
    </section></div>
  </section>;
}
