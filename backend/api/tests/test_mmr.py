import unittest

from app.retrieval.mmr import select_mmr


class MMRTests(unittest.TestCase):
    def test_diversity_can_prefer_a_distinct_candidate(self):
        candidates = [{"fused_score": 1.0}, {"fused_score": 0.99}, {"fused_score": 0.95}]
        vectors = [[1.0, 0.0], [1.0, 0.0], [0.0, 1.0]]
        self.assertEqual(select_mmr(candidates, vectors, 2, diversity=0.3), [candidates[0], candidates[2]])

    def test_zero_diversity_preserves_relevance_order(self):
        candidates = [{"fused_score": 1.0}, {"fused_score": 0.9}]
        self.assertEqual(select_mmr(candidates, [[1.0], [1.0]], 2, 0), candidates)

    def test_rejects_mismatched_vectors(self):
        with self.assertRaises(ValueError):
            select_mmr([{"fused_score": 1.0}], [], 1)
