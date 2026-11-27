FROM python:3.12-slim
RUN groupadd -g 1000 appuser && useradd -u 1000 -g 1000 -s /bin/sh appuser
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY programs ./programs
USER appuser
ENV EZGYM_DB_PATH=/data/ezgym.db
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
