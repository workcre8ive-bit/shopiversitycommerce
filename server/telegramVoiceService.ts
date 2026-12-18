import axios from "axios";
import path from "path";
import type { GoogleGenAI } from "@google/genai";

export interface DownloadedTelegramAudio {
  buffer: Buffer;
  mimeType: string;
  filePath: string;
  byteLength: number;
}

const MAX_TELEGRAM_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB safety ceiling

function inferAudioMimeType(filePath: string, fallbackMime?: string): string {
  const cleanFallback = String(fallbackMime || "").split(";")[0].trim().toLowerCase();
  const ext = path.extname(filePath || "").toLowerCase();
  if (ext === ".oga" || ext === ".ogg" || ext === ".opus") return "audio/ogg";
  if (ext === ".mp3") return "audio/mpeg";
  if (ext === ".m4a" || ext === ".mp4") return "audio/mp4";
  if (ext === ".wav") return "audio/wav";
  if (ext === ".webm") return "audio/webm";
  if (cleanFallback.startsWith("audio/")) return cleanFallback;
  return "audio/ogg";
}

/**
 * Downloads a Telegram voice note or audio attachment securely by validating
 * file_path returned from Telegram's Bot API and pinning host to api.telegram.org.
 */
export async function downloadTelegramAudio(
  botToken: string,
  fileId: string,
  declaredMimeType?: string
): Promise<DownloadedTelegramAudio> {
  const cleanToken = String(botToken || "").trim();
  const cleanFileId = String(fileId || "").trim();
  if (!cleanToken) throw new Error("Telegram bot token is not configured.");
  if (!cleanFileId || cleanFileId.length > 256 || /[/?#\\\s]/.test(cleanFileId)) {
    throw new Error("Invalid Telegram file_id.");
  }

  const getFileResp = await axios.get(`https://api.telegram.org/bot${cleanToken}/getFile`, {
    params: { file_id: cleanFileId },
    timeout: 10000,
  });

  const fileObj = getFileResp.data?.result;
  if (!getFileResp.data?.ok || !fileObj || typeof fileObj.file_path !== "string") {
    throw new Error("Telegram getFile did not return a valid file path.");
  }

  const declaredSize = Number(fileObj.file_size || 0);
  if (declaredSize > MAX_TELEGRAM_AUDIO_BYTES) {
    throw new Error("Telegram audio file exceeds the 10 MB safety limit.");
  }

  const rawFilePath = fileObj.file_path.replace(/^\/+/, "");
  if (!rawFilePath || rawFilePath.includes("..") || rawFilePath.includes("://")) {
    throw new Error("Rejected unsafe Telegram file_path.");
  }

  const downloadUrl = `https://api.telegram.org/file/bot${cleanToken}/${rawFilePath
    .split("/")
    .map((seg: string) => encodeURIComponent(seg))
    .join("/")}`;

  const fileResp = await axios.get(downloadUrl, {
    responseType: "arraybuffer",
    timeout: 15000,
    maxContentLength: MAX_TELEGRAM_AUDIO_BYTES,
    maxRedirects: 0,
  });

  const buffer = Buffer.from(fileResp.data);
  if (buffer.length === 0) {
    throw new Error("Downloaded Telegram audio file was empty.");
  }
  if (buffer.length > MAX_TELEGRAM_AUDIO_BYTES) {
    throw new Error("Downloaded Telegram audio file exceeds 10 MB limit.");
  }

  return {
    buffer,
    mimeType: inferAudioMimeType(rawFilePath, declaredMimeType),
    filePath: rawFilePath,
    byteLength: buffer.length,
  };
}

/**
 * Transcribes downloaded audio using Gemini native audio understanding (free/included Gemini SDK).
 */
export async function transcribeTelegramAudioWithGemini(
  audioAi: GoogleGenAI | null,
  audioBuffer: Buffer,
  mimeType: string
): Promise<string> {
  if (!audioAi) {
    throw new Error("Gemini API is not configured for voice transcription.");
  }
  const cleanMime = String(mimeType || "audio/ogg").split(";")[0].trim() || "audio/ogg";
  const base64Audio = audioBuffer.toString("base64");

  const interaction: any = await audioAi.interactions.create({
    model: "gemini-3.5-transcribe",
    input: [
      {
        type: "audio",
        data: base64Audio,
        mime_type: cleanMime,
      },
      {
        type: "text",
        text: "Transcribe this voice message from the Shopiversity administrator accurately. Return only the clean transcript text.",
      },
    ],
    store: false,
  });

  return String(interaction.output_text || "").trim();
}

/**
 * Generates spoken audio response (WAV) via Gemini's built-in TTS model (no third-party paid voice SaaS).
 */
export async function synthesizeTommzyTelegramReplyAudio(
  audioAi: GoogleGenAI | null,
  textToSpeak: string
): Promise<Buffer | null> {
  const cleanText = String(textToSpeak || "").trim();
  if (!audioAi || !cleanText) return null;

  try {
    const interaction: any = await audioAi.interactions.create({
      model: "gemini-3.8-flash-lite-tts",
      input: [
        {
          type: "text",
          text: cleanText.slice(0, 900),
          annotations: [
            {
              type: "speech_metadata",
              style: "Warm, clear, natural executive assistant named Tommzy",
            },
          ],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [
          {
            language: "en-US",
            voice: "Puck",
          },
        ],
      },
      store: false,
    });

    const b64 = interaction?.output_audio?.data;
    if (typeof b64 === "string" && b64.length > 0) {
      return Buffer.from(b64, "base64");
    }
    return null;
  } catch (err: any) {
    console.warn("[TELEGRAM VOICE TTS] Speech synthesis failed, falling back to text only:", err?.message || err);
    return null;
  }
}

/**
 * Sends a synthesized audio response back to the authenticated admin chat via Telegram Bot API.
 */
export async function sendTelegramAudioReply(
  botToken: string,
  chatId: string | number,
  audioBuffer: Buffer,
  options?: { replyToMessageId?: number; caption?: string }
): Promise<boolean> {
  const cleanToken = String(botToken || "").trim();
  if (!cleanToken || !audioBuffer || audioBuffer.length === 0) return false;

  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("title", "Tommzy Briefing");
  form.append("performer", "Tommzy");
  if (options?.replyToMessageId) {
    form.append("reply_to_message_id", String(options.replyToMessageId));
  }
  if (options?.caption) {
    form.append("caption", options.caption.slice(0, 900));
  }
  form.append("audio", new Blob([new Uint8Array(audioBuffer)], { type: "audio/wav" }), "tommzy-reply.wav");

  const resp = await axios.post(`https://api.telegram.org/bot${cleanToken}/sendAudio`, form, {
    timeout: 15000,
  });
  return Boolean(resp.data?.ok);
}

export function getTelegramVoicePipelineCapabilities(geminiConfigured: boolean) {
  return {
    supportedIncomingTypes: ["voice", "audio"],
    maxAudioBytes: MAX_TELEGRAM_AUDIO_BYTES,
    transcriptionModel: "gemini-3.5-transcribe",
    ttsModel: "gemini-3.8-flash-lite-tts",
    requiresPaidVoiceService: false,
    ready: geminiConfigured,
  };
}
