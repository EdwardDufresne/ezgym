FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py .
COPY db.py .
COPY schema.sql .
COPY prescription.py .
COPY blocks.py .
COPY workouts.py .
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
