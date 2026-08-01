import test from "node:test";
import assert from "node:assert/strict";

import { formatCurrentWeather, formatForecast, getWeatherDescription } from "./index.js";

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
