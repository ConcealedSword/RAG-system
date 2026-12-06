import unittest

from app.quality_metrics import score_question


class AlternativeSourcesTests(unittest.TestCase):
    def test_finding_one_equivalent_document_is_full_recall(self):
        result = score_question(["irrelevant", "b"], {"a", "b"}, 2, any_expected=True)
        self.assertEqual(result["recall"], 1.0)
        self.assertEqual(result["mrr"], 0.5)
        self.assertAlmostEqual(result["ndcg"], 0.6309297536)

    def test_all_expected_remains_the_default(self):
        self.assertEqual(score_question(["a"], {"a", "b"}, 2)["recall"], 0.5)

    def test_multiple_alternatives_cannot_make_ndcg_exceed_one(self):
        self.assertEqual(score_question(["a", "b"], {"a", "b"}, 2, any_expected=True)["ndcg"], 1.0)
