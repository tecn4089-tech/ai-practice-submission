# Задача 2. Python + внешний API + Docker

## Что делает

Скрипт обращается к публичному API Open-Meteo без ключа авторизации:

1. Геокодирует названия городов.
2. Получает текущую погоду и прогноз на 7 дней.
3. Рассчитывает обработанные показатели:
   - среднюю максимальную температуру за 7 дней;
   - среднюю минимальную температуру;
   - суммарные осадки;
   - количество дождливых дней;
   - простой индекс комфортности от 0 до 100.
4. Сортирует города по индексу комфортности.
5. Печатает таблицу в консоль и сохраняет результат в JSON или CSV.

## Структура

```text
task2-python-api-docker/
├── weather_report.py
├── requirements.txt
├── Dockerfile
└── output/
    └── example_output.json
```

## Запуск локально

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python weather_report.py --cities Moscow,Irkutsk,Berlin --format json --output output/weather_report.json
```

Для Linux/macOS активация окружения:

```bash
source .venv/bin/activate
```

## Запуск через Docker

```bash
docker build -t weather-report .
docker run --rm -v "%cd%/output:/app/output" weather-report
```

Для Linux/macOS:

```bash
docker run --rm -v "$(pwd)/output:/app/output" weather-report
```

## Пример запуска с CSV

```bash
python weather_report.py --cities Moscow,Irkutsk,Berlin --format csv --output output/weather_report.csv
```

## Обработка ошибок

- Ошибки сети и HTTP-статусов обрабатываются через `requests.RequestException`.
- Некорректный JSON обрабатывается отдельно.
- Если город не найден, в отчёте будет строка со статусом `error`, а не падение всего скрипта.
