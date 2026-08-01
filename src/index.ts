#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { homedir } from "os";
import { join } from "path";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { fileURLToPath } from "url";

// Config file handling
const CONFIG_DIR = join(homedir(), ".config", "open-meteo-mcp-lite");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");

interface Config {
  defaultLocation?: {
    name: string;
    latitude: number;
    longitude: number;
  };
}

function loadConfig(): Config {
  try {
    if (existsSync(CONFIG_FILE)) {
      return JSON.parse(readFileSync(CONFIG_FILE, "utf-8"));
    }
  } catch {
    // Ignore errors, return empty config
  }
  return {};
}

function saveConfig(config: Config): void {
  mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
}

// WMO Weather interpretation codes
const WMO_CODES: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Foggy",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  56: "Light freezing drizzle",
  57: "Dense freezing drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Slight snow",
  73: "Moderate snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Slight rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  85: "Slight snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail",
};

export function getWeatherDescription(code: number): string {
  return WMO_CODES[code] || `Unknown (${code})`;
}

// Open-Meteo API helpers
const GEOCODING_API = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_API = "https://api.open-meteo.com/v1/forecast";

interface GeocodingResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  elevation?: number;
  timezone: string;
  country?: string;
  country_code?: string;
  admin1?: string;
  population?: number;
}

interface GeocodingResponse {
  results?: GeocodingResult[];
}

interface ForecastResponse {
  latitude: number;
  longitude: number;
  elevation: number;
  timezone: string;
  timezone_abbreviation: string;
  current?: {
    time: string;
    temperature_2m: number;
    relative_humidity_2m: number;
    apparent_temperature: number;
    weather_code: number;
    surface_pressure: number;
    wind_speed_10m: number;
    wind_direction_10m: number;
    wind_gusts_10m: number;
    uv_index: number;
  };
  current_units?: Record<string, string>;
  daily?: {
    time: string[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    weather_code: number[];
    precipitation_sum: number[];
    precipitation_probability_max: number[];
    wind_speed_10m_max: number[];
    sunrise: string[];
    sunset: string[];
    surface_pressure_max?: number[];
    surface_pressure_min?: number[];
  };
  daily_units?: Record<string, string>;
  hourly?: {
    time: string[];
    temperature_2m: number[];
    relative_humidity_2m: number[];
    apparent_temperature: number[];
    weather_code: number[];
    precipitation_probability: number[];
    precipitation: number[];
    surface_pressure: number[];
    wind_speed_10m: number[];
    wind_direction_10m: number[];
    wind_gusts_10m: number[];
    uv_index: number[];
  };
  hourly_units?: Record<string, string>;
}

async function formatApiError(response: Response, apiName: string): Promise<Error> {
  let details = "";

  try {
    const body = (await response.text()).trim();
    if (body) {
      details = `: ${body.slice(0, 500)}`;
    }
  } catch {
    // Ignore body read errors and fall back to status-only error.
  }

  return new Error(`${apiName} API error: ${response.status} ${response.statusText}${details}`.trim());
}

async function searchLocation(query: string, limit = 5): Promise<GeocodingResult[]> {
  const url = new URL(GEOCODING_API);
  url.searchParams.set("name", query);
  url.searchParams.set("count", String(limit));
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw await formatApiError(response, "Geocoding");
  }

  const data = (await response.json()) as GeocodingResponse;
  return data.results || [];
}

async function getWeatherData(
  latitude: number,
  longitude: number,
  forecastDays = 7
): Promise<ForecastResponse> {
  const url = new URL(FORECAST_API);
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set(
    "current",
    "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index"
  );
  url.searchParams.set(
    "daily",
    "temperature_2m_max,temperature_2m_min,weather_code,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,sunrise,sunset"
  );
  url.searchParams.set("forecast_days", String(forecastDays));
  url.searchParams.set("timezone", "auto");

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw await formatApiError(response, "Forecast");
  }

  return (await response.json()) as ForecastResponse;
}

async function getHourlyWeatherData(
  latitude: number,
  longitude: number,
  forecastDays = 1
): Promise<ForecastResponse> {
  const url = new URL(FORECAST_API);
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set(
    "hourly",
    "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,precipitation_probability,precipitation,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index"
  );
  url.searchParams.set("forecast_days", String(forecastDays));
  url.searchParams.set("timezone", "auto");

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw await formatApiError(response, "Forecast");
  }

  return (await response.json()) as ForecastResponse;
}

export function formatCurrentWeather(data: ForecastResponse): string {
  const c = data.current;
  const units = data.current_units;
  if (!c || !units) return "No current weather data available";

  const lines = [
    `Current Weather (${data.timezone})`,
    `Time: ${c.time}`,
    "",
    `Temperature: ${c.temperature_2m}${units.temperature_2m}`,
    `Feels like: ${c.apparent_temperature}${units.apparent_temperature}`,
    `Humidity: ${c.relative_humidity_2m}${units.relative_humidity_2m}`,
    `Condition: ${getWeatherDescription(c.weather_code)}`,
    "",
    `Pressure: ${c.surface_pressure} ${units.surface_pressure}`,
    "",
    `Wind: ${c.wind_speed_10m} ${units.wind_speed_10m} from ${c.wind_direction_10m}${units.wind_direction_10m}`,
    `Gusts: ${c.wind_gusts_10m} ${units.wind_gusts_10m}`,
    `UV Index: ${c.uv_index}`,
  ];

  return lines.join("\n");
}

function formatDailyDate(dateString: string): string {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function formatForecast(data: ForecastResponse): string {
  const d = data.daily;
  const units = data.daily_units;
  if (!d || !units) return "No forecast data available";

  const lines = [`Weather Forecast (${data.timezone})`, ""];

  for (let i = 0; i < d.time.length; i++) {
    const date = formatDailyDate(d.time[i]);

    lines.push(`${date}`);
    lines.push(`  ${getWeatherDescription(d.weather_code[i])}`);
    lines.push(
      `  High: ${d.temperature_2m_max[i]}${units.temperature_2m_max} / Low: ${d.temperature_2m_min[i]}${units.temperature_2m_min}`
    );
    lines.push(
      `  Precipitation: ${d.precipitation_sum[i]}${units.precipitation_sum} (${d.precipitation_probability_max[i]}% chance)`
    );
    lines.push(`  Wind: up to ${d.wind_speed_10m_max[i]} ${units.wind_speed_10m_max}`);
    lines.push(`  Sunrise: ${d.sunrise[i].split("T")[1]} / Sunset: ${d.sunset[i].split("T")[1]}`);
    lines.push("");
  }

  return lines.join("\n");
}

export function formatHourlyForecast(data: ForecastResponse, hours: number): string {
  const h = data.hourly;
  const units = data.hourly_units;
  if (!h || !units) return "No hourly forecast data available";

  const lines = [`Hourly Forecast (${data.timezone})`, ""];
  const count = Math.min(hours, h.time.length);

  for (let i = 0; i < count; i++) {
    const [date, time] = h.time[i].split("T");
    const previousDate = i > 0 ? h.time[i - 1].split("T")[0] : undefined;

    if (date !== previousDate) {
      lines.push(formatDailyDate(date));
    }

    lines.push(
      `${time}  ${getWeatherDescription(h.weather_code[i])}  ${h.temperature_2m[i]}${units.temperature_2m}, feels ${h.apparent_temperature[i]}${units.apparent_temperature}`
    );
    lines.push(
      `       Humidity: ${h.relative_humidity_2m[i]}${units.relative_humidity_2m}, Pressure: ${h.surface_pressure[i]} ${units.surface_pressure}`
    );
    lines.push(
      `       Precip: ${h.precipitation[i]}${units.precipitation} (${h.precipitation_probability[i]}${units.precipitation_probability}), Wind: ${h.wind_speed_10m[i]} ${units.wind_speed_10m} from ${h.wind_direction_10m[i]}${units.wind_direction_10m}, Gusts: ${h.wind_gusts_10m[i]} ${units.wind_gusts_10m}, UV: ${h.uv_index[i]}`
    );
    lines.push("");
  }

  return lines.join("\n");
}

// Create MCP server
const server = new McpServer({
  name: "open-meteo-mcp-lite",
  version: "0.1.0",
});

const latitudeSchema = z.number().min(-90).max(90).describe("Latitude coordinate");
const longitudeSchema = z.number().min(-180).max(180).describe("Longitude coordinate");
const limitSchema = z.number().int().min(1).max(10).default(5).describe("Maximum number of results (1-10)");
const daysSchema = z.number().int().min(1).max(16).default(7).describe("Number of forecast days (1-16)");
const hoursSchema = z.number().int().min(1).max(384).default(24).describe("Number of forecast hours (1-384)");

function hasPartialCoordinates(latitude: number | undefined, longitude: number | undefined): boolean {
  return (latitude === undefined) !== (longitude === undefined);
}

function partialCoordinatesError() {
  return {
    content: [{ type: "text" as const, text: "Please provide both latitude and longitude, or neither." }],
    isError: true,
  };
}

// Tool: set_default_location
server.tool(
  "set_default_location",
  "Set a default location for weather queries when no location is specified",
  {
    location: z.string().optional().describe("City name to set as default"),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    name: z.string().optional().describe("Custom name for the location (used with coordinates)"),
  },
  async ({ location, latitude, longitude, name }) => {
    try {
      let lat: number;
      let lon: number;
      let locationName: string;

      if (hasPartialCoordinates(latitude, longitude)) {
        return partialCoordinatesError();
      }

      // If coordinates provided, use them directly
      if (latitude !== undefined && longitude !== undefined) {
        lat = latitude;
        lon = longitude;
        locationName = name || `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
      } else if (location) {
        // Otherwise geocode the location name
        const results = await searchLocation(location, 1);
        if (results.length === 0) {
          return {
            content: [{ type: "text", text: `Location "${location}" not found` }],
            isError: true,
          };
        }
        const loc = results[0];
        lat = loc.latitude;
        lon = loc.longitude;
        locationName = [loc.name, loc.admin1, loc.country].filter(Boolean).join(", ");
      } else {
        return {
          content: [{ type: "text", text: "Please provide either a location name or coordinates (latitude and longitude)" }],
          isError: true,
        };
      }

      const config = loadConfig();
      config.defaultLocation = {
        name: locationName,
        latitude: lat,
        longitude: lon,
      };
      saveConfig(config);

      return {
        content: [
          {
            type: "text",
            text: `Default location set to: ${locationName}\nCoordinates: ${lat}, ${lon}\n\nNow you can use get_weather, get_forecast, or get_hourly_forecast without specifying a location.`,
          },
        ],
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error setting default location: ${error}` }],
        isError: true,
      };
    }
  }
);

// Tool: get_default_location
server.tool(
  "get_default_location",
  "Get the currently configured default location",
  {},
  async () => {
    const config = loadConfig();
    if (!config.defaultLocation) {
      return {
        content: [
          {
            type: "text",
            text: "No default location set. Use set_default_location to configure one.",
          },
        ],
      };
    }

    return {
      content: [
        {
          type: "text",
          text: `Default location: ${config.defaultLocation.name}\nCoordinates: ${config.defaultLocation.latitude}, ${config.defaultLocation.longitude}`,
        },
      ],
    };
  }
);

// Tool: search_location
server.tool(
  "search_location",
  "Search for a location by name to get coordinates",
  {
    query: z.string().describe("City name or location to search for"),
    limit: limitSchema,
  },
  async ({ query, limit }) => {
    try {
      const results = await searchLocation(query, limit);

      if (results.length === 0) {
        return {
          content: [{ type: "text", text: `No locations found for "${query}"` }],
        };
      }

      const formatted = results
        .map((r, i) => {
          const parts = [r.name];
          if (r.admin1) parts.push(r.admin1);
          if (r.country) parts.push(r.country);
          return `${i + 1}. ${parts.join(", ")}\n   Coordinates: ${r.latitude}, ${r.longitude}\n   Timezone: ${r.timezone}`;
        })
        .join("\n\n");

      return {
        content: [{ type: "text", text: `Locations matching "${query}":\n\n${formatted}` }],
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error searching location: ${error}` }],
        isError: true,
      };
    }
  }
);

// Tool: get_weather
server.tool(
  "get_weather",
  "Get current weather conditions for a location",
  {
    location: z.string().optional().describe("City name to search for"),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
  },
  async ({ location, latitude, longitude }) => {
    try {
      let lat = latitude;
      let lon = longitude;
      let locationName = location;

      if (hasPartialCoordinates(lat, lon)) {
        return partialCoordinatesError();
      }

      // If location name provided, geocode it first
      if (location && (lat === undefined || lon === undefined)) {
        const results = await searchLocation(location, 1);
        if (results.length === 0) {
          return {
            content: [{ type: "text", text: `Location "${location}" not found` }],
            isError: true,
          };
        }
        lat = results[0].latitude;
        lon = results[0].longitude;
      }

      // Fall back to default location if no location specified
      if (lat === undefined || lon === undefined) {
        const config = loadConfig();
        if (config.defaultLocation) {
          lat = config.defaultLocation.latitude;
          lon = config.defaultLocation.longitude;
          locationName = config.defaultLocation.name;
        }
      }

      if (lat === undefined || lon === undefined) {
        return {
          content: [
            {
              type: "text",
              text: "No location specified and no default location set. Use set_default_location to configure one, or provide a location.",
            },
          ],
          isError: true,
        };
      }

      const data = await getWeatherData(lat, lon, 1);
      let formatted = formatCurrentWeather(data);
      if (locationName && !location) {
        formatted = `Location: ${locationName}\n\n${formatted}`;
      }

      return {
        content: [{ type: "text", text: formatted }],
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error getting weather: ${error}` }],
        isError: true,
      };
    }
  }
);

// Tool: get_forecast
server.tool(
  "get_forecast",
  "Get weather forecast for a location (up to 16 days)",
  {
    location: z.string().optional().describe("City name to search for"),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    days: daysSchema,
  },
  async ({ location, latitude, longitude, days }) => {
    try {
      let lat = latitude;
      let lon = longitude;
      let locationName = location;

      if (hasPartialCoordinates(lat, lon)) {
        return partialCoordinatesError();
      }

      // If location name provided, geocode it first
      if (location && (lat === undefined || lon === undefined)) {
        const results = await searchLocation(location, 1);
        if (results.length === 0) {
          return {
            content: [{ type: "text", text: `Location "${location}" not found` }],
            isError: true,
          };
        }
        lat = results[0].latitude;
        lon = results[0].longitude;
      }

      // Fall back to default location if no location specified
      if (lat === undefined || lon === undefined) {
        const config = loadConfig();
        if (config.defaultLocation) {
          lat = config.defaultLocation.latitude;
          lon = config.defaultLocation.longitude;
          locationName = config.defaultLocation.name;
        }
      }

      if (lat === undefined || lon === undefined) {
        return {
          content: [
            {
              type: "text",
              text: "No location specified and no default location set. Use set_default_location to configure one, or provide a location.",
            },
          ],
          isError: true,
        };
      }

      const data = await getWeatherData(lat, lon, days);
      let formatted = formatForecast(data);
      if (locationName && !location) {
        formatted = `Location: ${locationName}\n\n${formatted}`;
      }

      return {
        content: [{ type: "text", text: formatted }],
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error getting forecast: ${error}` }],
        isError: true,
      };
    }
  }
);

// Tool: get_hourly_forecast
server.tool(
  "get_hourly_forecast",
  "Get hourly weather forecast for a location (up to 384 hours / 16 days)",
  {
    location: z.string().optional().describe("City name to search for"),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    hours: hoursSchema,
  },
  async ({ location, latitude, longitude, hours }) => {
    try {
      let lat = latitude;
      let lon = longitude;
      let locationName = location;

      if (hasPartialCoordinates(lat, lon)) {
        return partialCoordinatesError();
      }

      // If location name provided, geocode it first
      if (location && (lat === undefined || lon === undefined)) {
        const results = await searchLocation(location, 1);
        if (results.length === 0) {
          return {
            content: [{ type: "text", text: `Location "${location}" not found` }],
            isError: true,
          };
        }
        lat = results[0].latitude;
        lon = results[0].longitude;
      }

      // Fall back to default location if no location specified
      if (lat === undefined || lon === undefined) {
        const config = loadConfig();
        if (config.defaultLocation) {
          lat = config.defaultLocation.latitude;
          lon = config.defaultLocation.longitude;
          locationName = config.defaultLocation.name;
        }
      }

      if (lat === undefined || lon === undefined) {
        return {
          content: [
            {
              type: "text",
              text: "No location specified and no default location set. Use set_default_location to configure one, or provide a location.",
            },
          ],
          isError: true,
        };
      }

      const forecastDays = Math.ceil(hours / 24);
      const data = await getHourlyWeatherData(lat, lon, forecastDays);
      let formatted = formatHourlyForecast(data, hours);
      if (locationName && !location) {
        formatted = `Location: ${locationName}\n\n${formatted}`;
      }

      return {
        content: [{ type: "text", text: formatted }],
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error getting hourly forecast: ${error}` }],
        isError: true,
      };
    }
  }
);

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(console.error);
}
