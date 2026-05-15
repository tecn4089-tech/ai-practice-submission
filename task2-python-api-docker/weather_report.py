"""Weather summary CLI using the public Open-Meteo API.

The script receives a list of city names, geocodes them, fetches a 7-day
forecast and prints/saves a compact processed report.
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import requests

GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
REQUEST_TIMEOUT = 12

WEATHER_CODES = {
    0: "ясно",
    1: "преимущественно ясно",
    2: "переменная облачность",
    3: "пасмурно",
    45: "туман",
    48: "изморозь/туман",
    51: "лёгкая морось",
    53: "морось",
    55: "сильная морось",
    61: "слабый дождь",
    63: "дождь",
    65: "сильный дождь",
    71: "слабый снег",
    73: "снег",
    75: "сильный снег",
    80: "ливень",
    81: "сильный ливень",
    82: "очень сильный ливень",
    95: "гроза",
}


@dataclass
class CityWeatherReport:
    city: str
    country: str
    latitude: float | None
    longitude: float | None
    current_temperature_c: float | None
    current_humidity_percent: float | None
    current_wind_kmh: float | None
    current_weather: str
    avg_max_temperature_c: float | None
    avg_min_temperature_c: float | None
    total_precipitation_mm: float | None
    rainy_days: int | None
    comfort_score: int | None
    status: str


class WeatherApiError(RuntimeError):
    """Raised when the weather API returns unavailable or malformed data."""


def fetch_json(url: str, params: dict[str, Any]) -> dict[str, Any]:
    """Fetch JSON and convert common HTTP/network errors into WeatherApiError."""
    try:
        response = requests.get(url, params=params, timeout=REQUEST_TIMEOUT)
        response.raise_for_status()
    except requests.RequestException as exc:
        raise WeatherApiError(f"HTTP error: {exc}") from exc

    try:
        data = response.json()
    except ValueError as exc:
        raise WeatherApiError("API returned non-JSON response") from exc

    if not isinstance(data, dict):
        raise WeatherApiError("Unexpected API response format")

    return data


def geocode_city(city_name: str) -> dict[str, Any]:
    """Find latitude, longitude and country for the city."""
    data = fetch_json(
        GEOCODING_URL,
        {
            "name": city_name,
            "count": 1,
            "language": "ru",
            "format": "json",
        },
    )

    results = data.get("results")
    if not results:
        raise WeatherApiError("City not found")

    first_result = results[0]
    required_fields = ["name", "latitude", "longitude"]
    if any(field not in first_result for field in required_fields):
        raise WeatherApiError("Geocoding response lacks required fields")

    return first_result


def fetch_forecast(latitude: float, longitude: float) -> dict[str, Any]:
    """Fetch current weather and 7-day daily forecast."""
    return fetch_json(
        FORECAST_URL,
        {
            "latitude": latitude,
            "longitude": longitude,
            "current": "temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m",
            "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum",
            "forecast_days": 7,
            "timezone": "auto",
        },
    )


def average(values: list[float | int]) -> float:
    if not values:
        raise WeatherApiError("Cannot calculate average for an empty list")
    return round(sum(values) / len(values), 1)


def calculate_comfort_score(avg_max_temp: float, precipitation: float, wind_speed: float) -> int:
    """Calculate a simple outdoor comfort score from 0 to 100."""
    score = 100

    # 18–25°C is treated as the most comfortable range.
    if avg_max_temp < 18:
        score -= min(int((18 - avg_max_temp) * 3), 35)
    elif avg_max_temp > 25:
        score -= min(int((avg_max_temp - 25) * 3), 35)

    score -= min(int(precipitation * 1.5), 30)
    score -= min(int(max(wind_speed - 20, 0) * 1.2), 20)

    return max(score, 0)


def build_report_for_city(city_name: str) -> CityWeatherReport:
    """Create a processed weather report for one city."""
    try:
        place = geocode_city(city_name)
        forecast = fetch_forecast(place["latitude"], place["longitude"])

        current = forecast.get("current", {})
        daily = forecast.get("daily", {})
        max_temps = daily.get("temperature_2m_max")
        min_temps = daily.get("temperature_2m_min")
        precipitation = daily.get("precipitation_sum")

        if not isinstance(current, dict) or not isinstance(max_temps, list) or not isinstance(min_temps, list):
            raise WeatherApiError("Forecast response lacks required fields")
        if not isinstance(precipitation, list):
            raise WeatherApiError("Forecast response lacks precipitation data")

        avg_max_temp = average(max_temps)
        avg_min_temp = average(min_temps)
        total_precipitation = round(sum(precipitation), 1)
        rainy_days = sum(1 for value in precipitation if value > 0)
        weather_code = current.get("weather_code")
        wind_speed = float(current.get("wind_speed_10m", 0))

        return CityWeatherReport(
            city=place.get("name", city_name),
            country=place.get("country", ""),
            latitude=round(float(place["latitude"]), 4),
            longitude=round(float(place["longitude"]), 4),
            current_temperature_c=current.get("temperature_2m"),
            current_humidity_percent=current.get("relative_humidity_2m"),
            current_wind_kmh=wind_speed,
            current_weather=WEATHER_CODES.get(weather_code, f"код {weather_code}"),
            avg_max_temperature_c=avg_max_temp,
            avg_min_temperature_c=avg_min_temp,
            total_precipitation_mm=total_precipitation,
            rainy_days=rainy_days,
            comfort_score=calculate_comfort_score(avg_max_temp, total_precipitation, wind_speed),
            status="ok",
        )
    except WeatherApiError as exc:
        return CityWeatherReport(
            city=city_name,
            country="",
            latitude=None,
            longitude=None,
            current_temperature_c=None,
            current_humidity_percent=None,
            current_wind_kmh=None,
            current_weather="",
            avg_max_temperature_c=None,
            avg_min_temperature_c=None,
            total_precipitation_mm=None,
            rainy_days=None,
            comfort_score=None,
            status=f"error: {exc}",
        )


def print_table(reports: list[CityWeatherReport]) -> None:
    """Print a compact console table."""
    headers = [
        "City",
        "Country",
        "Now °C",
        "Avg max °C",
        "Rain mm",
        "Rain days",
        "Comfort",
        "Status",
    ]
    rows = [
        [
            report.city,
            report.country,
            report.current_temperature_c,
            report.avg_max_temperature_c,
            report.total_precipitation_mm,
            report.rainy_days,
            report.comfort_score,
            report.status,
        ]
        for report in reports
    ]

    all_rows = [headers, *rows]
    widths = [max(len(str(row[index])) for row in all_rows) for index in range(len(headers))]

    for row_index, row in enumerate(all_rows):
        line = " | ".join(str(value).ljust(widths[index]) for index, value in enumerate(row))
        print(line)
        if row_index == 0:
            print("-+-".join("-" * width for width in widths))


def save_json(reports: list[CityWeatherReport], output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as file:
        json.dump([asdict(report) for report in reports], file, ensure_ascii=False, indent=2)


def save_csv(reports: list[CityWeatherReport], output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=list(asdict(reports[0]).keys()))
        writer.writeheader()
        for report in reports:
            writer.writerow(asdict(report))


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build a 7-day weather summary for cities.")
    parser.add_argument(
        "--cities",
        default="Moscow,Irkutsk,Berlin",
        help="Comma-separated city names. Example: Moscow,Irkutsk,Berlin",
    )
    parser.add_argument(
        "--format",
        choices=("json", "csv"),
        default="json",
        help="Output file format.",
    )
    parser.add_argument(
        "--output",
        default="output/weather_report.json",
        help="Path to output file.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    city_names = [city.strip() for city in args.cities.split(",") if city.strip()]

    if not city_names:
        print("No cities provided. Use --cities Moscow,Berlin", file=sys.stderr)
        return 2

    reports = [build_report_for_city(city) for city in city_names]
    reports.sort(key=lambda report: (report.comfort_score is None, -(report.comfort_score or 0)))

    print_table(reports)

    output_path = Path(args.output)
    if args.format == "json":
        save_json(reports, output_path)
    else:
        save_csv(reports, output_path)

    print(f"\nSaved report to: {output_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
