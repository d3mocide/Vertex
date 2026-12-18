"""Exercise the installed Whisper/PyAV audio decoding boundary without a model download."""
import io
import unittest
import wave

from faster_whisper.audio import decode_audio


class DecodeAudioTest(unittest.TestCase):
    def test_decodes_pcm_recording(self):
        sample = io.BytesIO()
        with wave.open(sample, 'wb') as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(16000)
            wav.writeframes(b'\x00\x00' * 3200)
        sample.seek(0)
        audio = decode_audio(sample)
        self.assertEqual(len(audio), 3200)


if __name__ == '__main__':
    unittest.main()
