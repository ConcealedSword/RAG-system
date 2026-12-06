FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Keep evaluation dependencies isolated from the API's pinned dependencies.
RUN python -m venv /opt/ragas && /opt/ragas/bin/pip install --no-cache-dir \
    ragas==0.2.15 langchain-ollama==0.2.3 langchain-community==0.3.20

COPY . .

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]
