"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from "livekit-client";

/**
 * Shiny Houses call page.
 *
 * Landing (logo, camera note, Julia's phone, EN/ES toggle) → Start →
 * POST /api/get-express-token (token + explicit dispatch of
 * "shiny-houses-agent") → join the room with camera + mic on → Rosa's
 * video fills the stage, the caller's camera sits in the corner.
 * YES / NO are click-only and free text goes through the same chat
 * channel (topic "lk.chat"), exactly like the BOLEY call pages.
 * There is NO payment gate: Julia's $10 Stripe link does not exist yet,
 * so the start button begins the call directly.
 */

type Lang = "en" | "es";
type Phase = "landing" | "connecting" | "live" | "ended" | "error";

const COPY = {
  en: {
    headline: "Show us your home. Get your cleaning estimate.",
    intro:
      "Walk through your home on camera with Rosa, room by room, and get a price range for your cleaning. Julia confirms your final price in person.",
    cameraNote:
      "Please keep your camera ON during the call — we need to see your home to give you a real estimate.",
    start: "Start My Video Walk-Through",
    connecting: "Connecting you to Rosa…",
    waiting: "Waiting for Rosa to join…",
    live: "You are live with Rosa",
    ended: "Call ended. Thank you!",
    startAgain: "Start Again",
    endCall: "End Call",
    yes: "YES",
    no: "NO",
    typePlaceholder: "Type here — or just talk…",
    send: "Send",
    preferTalk: "Prefer to talk first? Call Julia:",
    paused: "Calls are opening very soon. Please check back shortly!",
    errorStart: "The call could not be started. Please try again.",
  },
  es: {
    headline: "Muéstranos tu casa. Recibe tu estimado de limpieza.",
    intro:
      "Recorre tu casa por cámara con Rosa, cuarto por cuarto, y recibe un rango de precio para tu limpieza. Julia confirma tu precio final en persona.",
    cameraNote:
      "Por favor mantén tu cámara encendida durante la llamada — necesitamos ver tu casa para darte un estimado real.",
    start: "Comenzar mi recorrido por video",
    connecting: "Conectándote con Rosa…",
    waiting: "Esperando a que Rosa se una…",
    live: "Estás en vivo con Rosa",
    ended: "Llamada terminada. ¡Gracias!",
    startAgain: "Comenzar de nuevo",
    endCall: "Terminar llamada",
    yes: "SÍ",
    no: "NO",
    typePlaceholder: "Escribe aquí — o simplemente habla…",
    send: "Enviar",
    preferTalk: "¿Prefieres hablar primero? Llama a Julia:",
    paused: "Las llamadas abren muy pronto. ¡Vuelve en un momento!",
    errorStart: "La llamada no pudo comenzar. Inténtalo de nuevo.",
  },
} as const;

export default function ShinyHousesCallPage() {
  const [lang, setLang] = useState<Lang>("en");
  const [phase, setPhase] = useState<Phase>("landing");
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState("");
  const [text, setText] = useState("");
  const roomRef = useRef<Room | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pipRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLDivElement | null>(null);
  const t = COPY[lang];

  useEffect(() => {
    let cancelled = false;
    fetch("/api/get-express-token", { method: "GET" })
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled && d && typeof d.paused === "boolean") setPaused(d.paused);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const endCall = useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) await room.disconnect().catch(() => undefined);
    if (stageRef.current) stageRef.current.innerHTML = "";
    if (pipRef.current) pipRef.current.innerHTML = "";
    if (audioRef.current) audioRef.current.innerHTML = "";
    setPhase("ended");
  }, []);

  const startCall = useCallback(async () => {
    setPhase("connecting");
    setStatus(t.connecting);
    try {
      const res = await fetch("/api/get-express-token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-shiny-houses-attempt-id": crypto.randomUUID(),
        },
        body: JSON.stringify({ language: lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.participantToken || !data.serverUrl) {
        throw new Error(data.errorCode || "start_failed");
      }
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      room.on(
        RoomEvent.TrackSubscribed,
        (
          track: RemoteTrack,
          _pub: RemoteTrackPublication,
          _participant: RemoteParticipant
        ) => {
          if (track.kind === Track.Kind.Video && stageRef.current) {
            const el = track.attach();
            el.style.width = "100%";
            el.style.height = "100%";
            el.style.objectFit = "cover";
            stageRef.current.innerHTML = "";
            stageRef.current.appendChild(el);
            setStatus(t.live);
          }
          if (track.kind === Track.Kind.Audio && audioRef.current) {
            const el = track.attach();
            audioRef.current.appendChild(el);
          }
        }
      );
      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current) void endCall();
      });

      await room.connect(data.serverUrl, data.participantToken);
      await room.localParticipant.setCameraEnabled(true);
      await room.localParticipant.setMicrophoneEnabled(true);

      const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      if (camPub?.track && pipRef.current) {
        const el = camPub.track.attach();
        el.style.width = "100%";
        el.style.height = "100%";
        el.style.objectFit = "cover";
        pipRef.current.innerHTML = "";
        pipRef.current.appendChild(el);
      }
      setPhase("live");
      setStatus(t.waiting);
    } catch {
      roomRef.current = null;
      setPhase("error");
      setStatus(t.errorStart);
    }
  }, [lang, t, endCall]);

  const sendText = useCallback(async (value: string) => {
    const room = roomRef.current;
    const trimmed = value.trim();
    if (!room || !trimmed) return;
    await room.localParticipant
      .sendText(trimmed, { topic: "lk.chat" })
      .catch(() => undefined);
  }, []);

  const inCall = phase === "connecting" || phase === "live";

  return (
    <main style={{ maxWidth: 980, margin: "0 auto", padding: 20, textAlign: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="Shiny Houses Cleaning Services LLC" style={{ maxWidth: 300, width: "75%" }} />
      <div style={{ margin: "6px 0 2px" }}>
        <button onClick={() => setLang("en")} style={langBtn(lang === "en")}>EN</button>
        <button onClick={() => setLang("es")} style={langBtn(lang === "es")}>ES</button>
      </div>

      {!inCall && (
        <>
          <h1 style={{ color: "#1a237e", fontSize: 28, margin: "8px 0" }}>{t.headline}</h1>
          <p style={{ fontSize: 18, maxWidth: 560, margin: "12px auto", lineHeight: 1.45 }}>{t.intro}</p>
          <div style={noteStyle}>📷 {t.cameraNote}</div>
          {paused ? (
            <p style={{ fontSize: 19, fontWeight: 700, color: "#1a237e" }}>{t.paused}</p>
          ) : (
            <button onClick={() => void startCall()} style={startBtnStyle}>
              {phase === "ended" || phase === "error" ? t.startAgain : t.start}
            </button>
          )}
          {phase === "ended" && <p style={{ fontSize: 18 }}>{t.ended}</p>}
          {phase === "error" && <p style={{ color: "#b71c1c", fontSize: 17 }}>{status}</p>}
          <p style={{ fontSize: 19 }}>
            {t.preferTalk}{" "}
            <a href="tel:+16786001389" style={{ color: "#1a237e", fontWeight: 700 }}>
              +1 (678) 600-1389
            </a>
          </p>
        </>
      )}

      {inCall && (
        <>
          <p style={{ fontSize: 17, fontWeight: 700, color: "#1a237e", margin: "6px 0" }}>{status}</p>
          <div style={stageWrapStyle}>
            <div ref={stageRef} style={stageStyle} />
            <div ref={pipRef} style={pipStyle} />
          </div>
          <div ref={audioRef} style={{ display: "none" }} />
          <div style={{ display: "flex", gap: 14, justifyContent: "center", margin: "14px 0" }}>
            <button onClick={() => void sendText("YES")} style={yesBtnStyle}>{t.yes}</button>
            <button onClick={() => void sendText("NO")} style={noBtnStyle}>{t.no}</button>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendText(text);
              setText("");
            }}
            style={{ display: "flex", gap: 8, justifyContent: "center" }}
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t.typePlaceholder}
              style={inputStyle}
            />
            <button type="submit" style={sendBtnStyle}>{t.send}</button>
          </form>
          <button onClick={() => void endCall()} style={endBtnStyle}>{t.endCall}</button>
        </>
      )}
    </main>
  );
}

const langBtn = (active: boolean): React.CSSProperties => ({
  border: active ? "2px solid #1a237e" : "2px solid #c5cae9",
  background: active ? "#1a237e" : "#fff",
  color: active ? "#fff" : "#1a237e",
  borderRadius: 8,
  padding: "4px 12px",
  margin: "0 3px",
  fontWeight: 700,
  cursor: "pointer",
});
const noteStyle: React.CSSProperties = {
  background: "#fff9c4",
  border: "2px solid #f9a825",
  borderRadius: 12,
  padding: 14,
  maxWidth: 560,
  margin: "16px auto",
  fontSize: 16,
};
const startBtnStyle: React.CSSProperties = {
  display: "inline-block",
  background: "#2e5cb8",
  color: "#fff",
  fontSize: 20,
  fontWeight: 700,
  padding: "16px 32px",
  borderRadius: 12,
  border: 0,
  cursor: "pointer",
  margin: "10px 0",
};
const stageWrapStyle: React.CSSProperties = {
  position: "relative",
  maxWidth: 860,
  margin: "0 auto",
  aspectRatio: "16 / 10",
  background: "#0d1230",
  borderRadius: 16,
  overflow: "hidden",
};
const stageStyle: React.CSSProperties = { position: "absolute", inset: 0 };
const pipStyle: React.CSSProperties = {
  position: "absolute",
  right: 12,
  bottom: 12,
  width: "26%",
  aspectRatio: "3 / 4",
  background: "#1a237e",
  borderRadius: 12,
  overflow: "hidden",
  border: "2px solid #fff",
};
const yesBtnStyle: React.CSSProperties = {
  background: "#2e7d32",
  color: "#fff",
  fontSize: 22,
  fontWeight: 800,
  padding: "14px 44px",
  borderRadius: 12,
  border: 0,
  cursor: "pointer",
};
const noBtnStyle: React.CSSProperties = {
  ...yesBtnStyle,
  background: "#c62828",
};
const inputStyle: React.CSSProperties = {
  flex: "1 1 auto",
  maxWidth: 480,
  fontSize: 17,
  padding: "12px 14px",
  borderRadius: 10,
  border: "2px solid #c5cae9",
};
const sendBtnStyle: React.CSSProperties = {
  background: "#2e5cb8",
  color: "#fff",
  fontSize: 17,
  fontWeight: 700,
  padding: "12px 22px",
  borderRadius: 10,
  border: 0,
  cursor: "pointer",
};
const endBtnStyle: React.CSSProperties = {
  marginTop: 16,
  background: "#fff",
  color: "#c62828",
  fontSize: 16,
  fontWeight: 700,
  padding: "10px 24px",
  borderRadius: 10,
  border: "2px solid #c62828",
  cursor: "pointer",
};
