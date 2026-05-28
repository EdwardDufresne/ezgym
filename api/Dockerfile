FROM python:3.12-slim
RUN groupadd -g 1000 appuser && useradd -u 1000 -g 1000 -s /bin/sh appuser
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py .
COPY db.py .
COPY schema.sql .
COPY prescription.py .
COPY blocks.py .
COPY workouts.py .
USER appuser
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
