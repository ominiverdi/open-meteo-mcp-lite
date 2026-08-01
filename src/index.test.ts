import test from "node:test";
import assert from "node:assert/strict";

import { formatCurrentWeather, formatForecast, formatHourlyForecast, getWeatherDescription } from "./index.js";

test("getWeatherDescription returns WMO descriptions and unknown fallback", () => {
  assert.equal(getWeatherDescription(0), "Clear sky");
  assert.equal(getWeatherDescription(999), "Unknown (999)");
});

test("formatCurrentWeather formats current conditions", () => {
  const result = formatCurrentWeather({
    latitude: 41.38879,
    longitude: 2.15899,
    elevation: 12,
    timezone: "Europe/Madrid",
    timezone_abbreviation: "GMT+1",
    current: {
      time: "2025-01-19T22:00",
      temperature_2m: 8.5,
      relative_humidity_2m: 72,
      apparent_temperature: 6.2,
      weather_code: 2,
      surface_pressure: 1023.4,
      wind_speed_10m: 12.3,
      wind_direction_10m: 270,
      wind_gusts_10m: 18.5,
      uv_index: 0,
    },
    current_units: {
      temperature_2m: "°C",
      relative_humidity_2m: "%",
      apparent_temperature: "°C",
      surface_pressure: "hPa",
      wind_speed_10m: "km/h",
      wind_direction_10m: "°",
      wind_gusts_10m: "km/h",
    },
  });

  assert.match(result, /Current Weather \(Europe\/Madrid\)/);
  assert.match(result, /Temperature: 8.5°C/);
  assert.match(result, /Condition: Partly cloudy/);
  assert.match(result, /Pressure: 1023.4 hPa/);
});

test("formatForecast formats daily forecast output", () => {
  const originalTimezone = process.env.TZ;
  process.env.TZ = "UTC";

  try {
    const result = formatForecast({
      latitude: 41.38879,
      longitude: 2.15899,
      elevation: 12,
      timezone: "Europe/Madrid",
      timezone_abbreviation: "GMT+1",
      daily: {
        time: ["2025-01-20"],
        temperature_2m_max: [14],
        temperature_2m_min: [5],
        weather_code: [2],
        precipitation_sum: [0],
        precipitation_probability_max: [0],
        wind_speed_10m_max: [15],
        sunrise: ["2025-01-20T08:15"],
        sunset: ["2025-01-20T18:02"],
      },
      daily_units: {
        temperature_2m_max: "°C",
        temperature_2m_min: "°C",
        precipitation_sum: "mm",
        wind_speed_10m_max: "km/h",
      },
    });

    assert.match(result, /Mon, Jan 20/);
    assert.match(result, /High: 14°C \/ Low: 5°C/);
    assert.match(result, /Sunrise: 08:15 \/ Sunset: 18:02/);
  } finally {
    if (originalTimezone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTimezone;
    }
  }
});

test("formatHourlyForecast formats requested hourly entries", () => {
  const result = formatHourlyForecast(
    {
      latitude: 41.38879,
      longitude: 2.15899,
      elevation: 12,
      timezone: "Europe/Madrid",
      timezone_abbreviation: "GMT+1",
      hourly: {
        time: ["2025-01-20T00:00", "2025-01-20T01:00"],
        temperature_2m: [8.5, 8.1],
        relative_humidity_2m: [72, 74],
        apparent_temperature: [6.2, 5.9],
        weather_code: [2, 3],
        precipitation_probability: [0, 10],
        precipitation: [0, 0.1],
        surface_pressure: [1023.4, 1023.1],
        wind_speed_10m: [12.3, 11.7],
        wind_direction_10m: [270, 265],
        wind_gusts_10m: [18.5, 17.9],
        uv_index: [0, 0],
      },
      hourly_units: {
        temperature_2m: "°C",
        relative_humidity_2m: "%",
        apparent_temperature: "°C",
        precipitation_probability: "%",
        precipitation: "mm",
        surface_pressure: "hPa",
        wind_speed_10m: "km/h",
        wind_direction_10m: "°",
        wind_gusts_10m: "km/h",
      },
    },
    1
  );

  assert.match(result, /Hourly Forecast \(Europe\/Madrid\)/);
  assert.match(result, /Mon, Jan 20/);
  assert.match(result, /00:00  Partly cloudy  8.5°C, feels 6.2°C/);
  assert.match(result, /Humidity: 72%, Pressure: 1023.4 hPa/);
  assert.match(result, /Precip: 0mm \(0%\), Wind: 12.3 km\/h from 270°/);
  assert.doesNotMatch(result, /01:00/);
});
