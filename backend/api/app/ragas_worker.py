"""Run RAGAS in the isolated evaluation environment; JSON input and output."""
import asyncio
import json
import math
import os
import sys

os.environ.setdefault("RAGAS_DO_NOT_TRACK", "true")


async def main():
    from langchain_ollama import ChatOllama, OllamaEmbeddings
    from ragas import SingleTurnSample
    from ragas.embeddings import LangchainEmbeddingsWrapper
    from ragas.llms import LangchainLLMWrapper
    from ragas.metrics import Faithfulness, ResponseRelevancy

    data = json.load(sys.stdin)
    base_url = os.environ.get("RAGAS_OLLAMA_URL", "http://host.docker.internal:11500")
    judge = LangchainLLMWrapper(ChatOllama(model="gpt-oss:20b", base_url=base_url, temperature=0))
    embeddings = LangchainEmbeddingsWrapper(OllamaEmbeddings(model="nomic-embed-text:v1.5", base_url=base_url))
    sample = SingleTurnSample(user_input=data["question"], response=data["answer"], retrieved_contexts=data["contexts"])
    out = {}
    for key, metric in (("faithfulness", Faithfulness(llm=judge)), ("answer_relevancy", ResponseRelevancy(llm=judge, embeddings=embeddings))):
        try:
            score = float(await metric.single_turn_ascore(sample))
            out[key] = score if math.isfinite(score) else None
            if out[key] is None:
                out[key + "_error"] = "Judge returned no valid score."
        except Exception as exc:
            out[key] = None
            out[key + "_error"] = str(exc)
    print(json.dumps(out), flush=True)


if __name__ == "__main__":
    asyncio.run(main())
