"""Word probabilities from the speech server are kept only when every word has one (main._word_confidence)."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from main import _word_confidence  # noqa: E402


class WordConfidenceTest(unittest.TestCase):
    def test_orion_style_words(self):
        r = SimpleNamespace(text="Engine 5-3, copy.", words=[
            {"word": "Engine", "start": 0.0, "end": 0.4, "probability": 1.0},
            {"word": "5-3,", "start": 0.5, "end": 0.9, "probability": 0.4219},
            {"word": "copy.", "start": 1.0, "end": 1.3, "probability": 0.98}])
        self.assertEqual(_word_confidence(r), [["Engine", 1.0], ["5-3,", 0.422], ["copy.", 0.98]])

    def test_objects_as_well_as_dicts(self):
        r = SimpleNamespace(words=[SimpleNamespace(word=" Medic", probability=0.7)])
        self.assertEqual(_word_confidence(r), [["Medic", 0.7]])

    def test_words_without_probability_are_dropped(self):
        # OpenAI's verbose_json words carry timings only.
        r = SimpleNamespace(words=[{"word": "Engine", "start": 0.0, "end": 0.4}])
        self.assertIsNone(_word_confidence(r))

    def test_no_words(self):
        self.assertIsNone(_word_confidence(SimpleNamespace(text="hi")))
        self.assertIsNone(_word_confidence(SimpleNamespace(text="hi", words=None)))


if __name__ == "__main__":
    unittest.main()
