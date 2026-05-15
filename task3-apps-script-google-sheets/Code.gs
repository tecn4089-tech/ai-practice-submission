/**
 * Apps Script для Google Таблицы.
 * Получает прогноз погоды через Open-Meteo и записывает обработанные данные в лист Weather.
 */

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const INPUT_SHEET_NAME = 'Input';
const RESULT_SHEET_NAME = 'Weather';

/**
 * Простой триггер Google Sheets: добавляет меню при открытии таблицы.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Weather API')
    .addItem('Обновить прогноз', 'fetchWeatherSummaryToSheet')
    .addItem('Создать ежедневный триггер', 'createDailyWeatherTrigger')
    .addToUi();
}

/**
 * Основная функция: читает города, запрашивает API и записывает результат в таблицу.
 */
function fetchWeatherSummaryToSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const inputSheet = getOrCreateInputSheet_(spreadsheet);
  const resultSheet = getOrCreateSheet_(spreadsheet, RESULT_SHEET_NAME);

  resultSheet.clear();
  resultSheet.getRange('A1:K1').setValues([[
    'Город',
    'Страна',
    'Широта',
    'Долгота',
    'Сейчас, °C',
    'Средний максимум 7 дней, °C',
    'Средний минимум 7 дней, °C',
    'Осадки за 7 дней, мм',
    'Дождливых дней',
    'Индекс комфортности',
    'Статус'
  ]]);

  const cities = readCities_(inputSheet);

  if (cities.length === 0) {
    resultSheet.getRange('A2:K2').setValues([[
      '', '', '', '', '', '', '', '', '', '', 'Ошибка: заполните города на листе Input в столбце A'
    ]]);
    return;
  }

  const rows = cities.map(function(city) {
    try {
      const place = geocodeCity_(city);
      const forecast = fetchForecast_(place.latitude, place.longitude);
      const summary = buildWeatherSummary_(forecast);

      return [
        place.name,
        place.country || '',
        round_(place.latitude, 4),
        round_(place.longitude, 4),
        summary.currentTemperature,
        summary.avgMaxTemperature,
        summary.avgMinTemperature,
        summary.totalPrecipitation,
        summary.rainyDays,
        summary.comfortScore,
        'ok'
      ];
    } catch (error) {
      return [city, '', '', '', '', '', '', '', '', '', 'Ошибка: ' + error.message];
    }
  });

  resultSheet.getRange(2, 1, rows.length, 11).setValues(rows);
  resultSheet.autoResizeColumns(1, 11);
  resultSheet.getRange('M1').setValue('Последнее обновление');
  resultSheet.getRange('M2').setValue(new Date());
}

/**
 * Создаёт ежедневный time-driven trigger на 09:00.
 * Запускать один раз вручную из редактора Apps Script.
 */
function createDailyWeatherTrigger() {
  ScriptApp.newTrigger('fetchWeatherSummaryToSheet')
    .timeBased()
    .everyDays(1)
    .atHour(9)
    .create();
}

function readCities_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  return sheet
    .getRange(2, 1, lastRow - 1, 1)
    .getValues()
    .flat()
    .map(function(value) { return String(value).trim(); })
    .filter(function(value) { return value.length > 0; });
}

function geocodeCity_(cityName) {
  const url = GEOCODING_URL
    + '?name=' + encodeURIComponent(cityName)
    + '&count=1&language=ru&format=json';

  const data = fetchJson_(url);

  if (!data.results || data.results.length === 0) {
    throw new Error('город не найден');
  }

  const place = data.results[0];
  if (!place.latitude || !place.longitude) {
    throw new Error('API геокодинга вернул неполные данные');
  }

  return place;
}

function fetchForecast_(latitude, longitude) {
  const params = [
    'latitude=' + encodeURIComponent(latitude),
    'longitude=' + encodeURIComponent(longitude),
    'current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m',
    'daily=temperature_2m_max,temperature_2m_min,precipitation_sum',
    'forecast_days=7',
    'timezone=auto'
  ].join('&');

  return fetchJson_(FORECAST_URL + '?' + params);
}

function fetchJson_(url) {
  const response = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true,
    followRedirects: true
  });

  const statusCode = response.getResponseCode();
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error('HTTP ' + statusCode);
  }

  try {
    return JSON.parse(response.getContentText());
  } catch (error) {
    throw new Error('API вернул некорректный JSON');
  }
}

function buildWeatherSummary_(forecast) {
  if (!forecast.current || !forecast.daily) {
    throw new Error('в ответе API нет current или daily');
  }

  const maxTemperatures = forecast.daily.temperature_2m_max;
  const minTemperatures = forecast.daily.temperature_2m_min;
  const precipitation = forecast.daily.precipitation_sum;

  if (!Array.isArray(maxTemperatures) || !Array.isArray(minTemperatures) || !Array.isArray(precipitation)) {
    throw new Error('в ответе API нет нужных массивов прогноза');
  }

  const avgMaxTemperature = average_(maxTemperatures);
  const avgMinTemperature = average_(minTemperatures);
  const totalPrecipitation = round_(sum_(precipitation), 1);
  const rainyDays = precipitation.filter(function(value) { return value > 0; }).length;
  const windSpeed = Number(forecast.current.wind_speed_10m || 0);

  return {
    currentTemperature: forecast.current.temperature_2m,
    avgMaxTemperature: avgMaxTemperature,
    avgMinTemperature: avgMinTemperature,
    totalPrecipitation: totalPrecipitation,
    rainyDays: rainyDays,
    comfortScore: calculateComfortScore_(avgMaxTemperature, totalPrecipitation, windSpeed)
  };
}

function calculateComfortScore_(avgMaxTemperature, precipitation, windSpeed) {
  let score = 100;

  if (avgMaxTemperature < 18) {
    score -= Math.min(Math.floor((18 - avgMaxTemperature) * 3), 35);
  } else if (avgMaxTemperature > 25) {
    score -= Math.min(Math.floor((avgMaxTemperature - 25) * 3), 35);
  }

  score -= Math.min(Math.floor(precipitation * 1.5), 30);
  score -= Math.min(Math.floor(Math.max(windSpeed - 20, 0) * 1.2), 20);

  return Math.max(score, 0);
}

function average_(values) {
  return round_(sum_(values) / values.length, 1);
}

function sum_(values) {
  return values.reduce(function(total, value) {
    return total + Number(value || 0);
  }, 0);
}

function round_(value, digits) {
  const multiplier = Math.pow(10, digits);
  return Math.round(Number(value) * multiplier) / multiplier;
}

function getOrCreateInputSheet_(spreadsheet) {
  const sheet = getOrCreateSheet_(spreadsheet, INPUT_SHEET_NAME);

  if (sheet.getLastRow() === 0) {
    sheet.getRange('A1').setValue('Город');
    sheet.getRange('A2:A4').setValues([['Moscow'], ['Irkutsk'], ['Berlin']]);
  }

  return sheet;
}

function getOrCreateSheet_(spreadsheet, name) {
  return spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
}
