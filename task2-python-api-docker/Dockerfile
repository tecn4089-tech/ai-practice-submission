FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY weather_report.py .

CMD ["python", "weather_report.py", "--cities", "Moscow,Irkutsk,Berlin", "--format", "json", "--output", "output/weather_report.json"]
