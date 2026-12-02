# Backend in a Linux container: for PCs where Windows blocks Python DLLs
# ("An Application Control policy has blocked this file").
#   docker compose --profile api up -d --build
FROM python:3.11-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 8000
CMD ["python", "run.py"]
