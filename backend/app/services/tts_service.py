"""
Text-to-Speech (TTS) Service Abstraction for DharVani
Provides fast, cached multi-provider audio synthesis supporting Telugu, Hindi,
Tamil, Kannada, Marathi, and English using edge-tts with async gTTS fallback.
"""

import asyncio
import base64
import io
import logging
from collections import OrderedDict
from typing import Any, Dict, Tuple

logger = logging.getLogger("rythubandhu.tts")

EDGE_TTS_VOICES: Dict[str, str] = {
    "te": "te-IN-ShrutiNeural",
    "hi": "hi-IN-SwaraNeural",
    "ta": "ta-IN-PallaviNeural",
    "kn": "kn-IN-SapnaNeural",
    "mr": "mr-IN-AarohiNeural",
    "en": "en-IN-NeerjaNeural",
}

_MAX_CACHE_ENTRIES = 128
# Cache maps (lang_code, normalized_text) -> (raw_mp3_bytes, provider_name)
_tts_cache: "OrderedDict[Tuple[str, str], Tuple[bytes, str]]" = OrderedDict()


def _gtts_synthesize_bytes(text: str, lang_code: str) -> bytes:
    """Blocking gTTS call intended to run inside asyncio.to_thread()."""
    from gtts import gTTS

    tts = gTTS(text=text, lang=lang_code, slow=False)
    mp3_fp = io.BytesIO()
    tts.write_to_fp(mp3_fp)
    return mp3_fp.getvalue()


async def _edge_tts_synthesize_bytes(text: str, voice: str) -> bytes:
    """Async Microsoft Edge neural TTS synthesis."""
    import edge_tts

    communicate = edge_tts.Communicate(text=text, voice=voice)
    mp3_fp = io.BytesIO()
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            mp3_fp.write(chunk["data"])
    return mp3_fp.getvalue()


def _cache_put(cache_key: Tuple[str, str], audio_bytes: bytes, provider: str) -> None:
    _tts_cache[cache_key] = (audio_bytes, provider)
    _tts_cache.move_to_end(cache_key)
    while len(_tts_cache) > _MAX_CACHE_ENTRIES:
        _tts_cache.popitem(last=False)


class TTSService:
    """TTS Service Abstraction for farmer-facing audio playback."""

    @staticmethod
    def get_language_code(lang: str) -> str:
        low = (lang or "te").lower()
        if low.startswith("te") or "telugu" in low:
            return "te"
        if low.startswith("hi") or "hindi" in low:
            return "hi"
        if low.startswith("ta") or "tamil" in low:
            return "ta"
        if low.startswith("kn") or "kannada" in low:
            return "kn"
        if low.startswith("mr") or "marathi" in low:
            return "mr"
        return "en"

    @classmethod
    def clear_cache(cls) -> None:
        """Clears the in-memory TTS audio cache."""
        _tts_cache.clear()

    @classmethod
    def get_cached_bytes(cls, text: str, language: str = "te") -> Tuple[bytes, str] | None:
        if not text or not text.strip():
            return None
        clean_lang = cls.get_language_code(language)
        cache_key = (clean_lang, text.strip())
        cached = _tts_cache.get(cache_key)
        if cached is not None:
            _tts_cache.move_to_end(cache_key)
            return cached
        return None

    @classmethod
    async def stream_speech_bytes(cls, text: str, language: str = "te"):
        """
        Async generator yielding raw MP3 chunks as soon as edge-tts produces them.
        Caches the full MP3 bytes in memory once finished so repeat plays are instant.
        """
        clean_lang = cls.get_language_code(language)
        normalized_text = (text or "").strip()
        if not normalized_text:
            return

        cache_key = (clean_lang, normalized_text)
        cached = _tts_cache.get(cache_key)
        if cached is not None:
            _tts_cache.move_to_end(cache_key)
            yield cached[0]
            return

        voice = EDGE_TTS_VOICES.get(clean_lang, EDGE_TTS_VOICES["en"])
        collected = bytearray()
        emitted_any = False

        try:
            import edge_tts

            communicate = edge_tts.Communicate(text=normalized_text, voice=voice)
            async for chunk in communicate.stream():
                if chunk.get("type") == "audio" and chunk.get("data"):
                    data = chunk["data"]
                    emitted_any = True
                    collected.extend(data)
                    yield data
        except Exception as edge_err:
            logger.warning(f"[TTSService] edge-tts stream failed: {edge_err}")

        if emitted_any and collected:
            _cache_put(cache_key, bytes(collected), "edge-tts")
            return

        # Fall back to non-blocking gTTS only if edge-tts emitted nothing
        try:
            gtts_bytes = await asyncio.to_thread(
                _gtts_synthesize_bytes, normalized_text, clean_lang
            )
            if gtts_bytes:
                _cache_put(cache_key, gtts_bytes, "gtts")
                yield gtts_bytes
        except Exception as gtts_err:
            logger.warning(f"[TTSService] gTTS stream fallback failed: {gtts_err}")

    @classmethod
    async def synthesize_speech(
        cls,
        text: str,
        language: str = "te"
    ) -> Dict[str, Any]:
        """
        Synthesizes spoken agricultural advice into audio bytes / base64 data.
        Checks an in-memory LRU cache first, then uses edge-tts (fast neural
        Indian voices), falling back to gTTS inside asyncio.to_thread().
        """
        if not text or not text.strip():
            return {"success": False, "error": "Empty text for speech synthesis."}

        clean_lang = cls.get_language_code(language)
        normalized_text = text.strip()
        cache_key = (clean_lang, normalized_text)

        cached = _tts_cache.get(cache_key)
        if cached is not None:
            _tts_cache.move_to_end(cache_key)
            audio_bytes, provider = cached
            b64_audio = base64.b64encode(audio_bytes).decode("utf-8")
            return {
                "success": True,
                "audio_base64": f"data:audio/mp3;base64,{b64_audio}",
                "text": text,
                "language": clean_lang,
                "cached": True,
                "provider": provider,
            }

        audio_bytes: bytes = b""
        provider = "edge-tts"
        voice = EDGE_TTS_VOICES.get(clean_lang, EDGE_TTS_VOICES["en"])

        try:
            audio_bytes = await _edge_tts_synthesize_bytes(normalized_text, voice)
        except Exception as edge_err:
            logger.warning(f"[TTSService] edge-tts unavailable, falling back to gTTS: {edge_err}")
            audio_bytes = b""

        if not audio_bytes:
            provider = "gtts"
            try:
                audio_bytes = await asyncio.to_thread(
                    _gtts_synthesize_bytes, normalized_text, clean_lang
                )
            except Exception as gtts_err:
                logger.warning(f"[TTSService] gTTS synthesis fallback note: {gtts_err}")
                return {
                    "success": True,
                    "audio_base64": None,
                    "text": text,
                    "language": clean_lang,
                    "cached": False,
                    "client_speech_synthesis": True,
                }

        _cache_put(cache_key, audio_bytes, provider)
        b64_audio = base64.b64encode(audio_bytes).decode("utf-8")
        audio_data_url = f"data:audio/mp3;base64,{b64_audio}"

        return {
            "success": True,
            "audio_base64": audio_data_url,
            "text": text,
            "language": clean_lang,
            "cached": False,
            "provider": provider,
        }
