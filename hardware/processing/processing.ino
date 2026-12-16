#include <WiFiS3.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include "Adafruit_VEML6070.h"
#include "secrets.h"  // copy secrets.example.h

Adafruit_VEML6070 uv = Adafruit_VEML6070();


const int   SERVER_PORT   = 5102;
const char* SERVER_PATH   = "/readings";

const int SOIL_SIG   = A0;
const int SOIL_POWER = 7;

// Send interval
const unsigned long SEND_INTERVAL = 10UL * 60 * 1000;  // soil changes slowly

WiFiClient client;
unsigned long lastSendTime = 0 - SEND_INTERVAL;  // send once straight away

void connectWiFi() {
  Serial.print("\nConnecting to: ");
  Serial.println(WIFI_SSID);

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 40) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n WiFi connected!");
    Serial.print("   Arduino IP: ");
    Serial.println(WiFi.localIP());
    Serial.print("   Posting to: http://");
    Serial.print(SERVER_HOST);
    Serial.println(SERVER_PATH);
  } else {
    Serial.println("\n WiFi connection failed.");
  }
}

// Calibrate both for each probe and field. They are raw probe readings:
//   RAW_WILTING: soil so dry that plants wilt and do not recover overnight
//   RAW_FULL:    a day or two after heavy rain, once the soil has stopped draining
// These are the hackathon probe's limits in air and in water, so replace them.
const int RAW_WILTING = 27;
const int RAW_FULL    = 887;

// 0 = wilting point, 100 = field capacity. The log flattens this probe's curve.
float usableWaterPercent(int raw) {
  float position = log(max(raw - RAW_WILTING + 1, 1)) / log(RAW_FULL - RAW_WILTING + 1.0);
  return constrain(position * 100.0, 0.0, 150.0);
}

int readSoil() {
  digitalWrite(SOIL_POWER, HIGH); // Power the probe
  delay(10);                      // Brief settle time
  int raw = analogRead(SOIL_SIG);
  digitalWrite(SOIL_POWER, LOW);  // Power off (reduces corrosion)
  int moisture = (int) usableWaterPercent(raw);
  return moisture;
}

void postReading(int moisture, int light) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("WiFi lost, reconnecting...");
    connectWiFi();
    if (WiFi.status() != WL_CONNECTED) return;
  }

  // Build JSON payload
  StaticJsonDocument<200> doc;
  doc["moisture"] = moisture;
  doc["light"]    = light; 
                        
  String body;
  serializeJson(doc, body);

  Serial.print("\nPOST moisture: ");
  Serial.print(moisture);
  Serial.println("%");

  Serial.print("\nPOST light: ");
  Serial.println(light);

  if (!client.connect(SERVER_HOST, SERVER_PORT)) {
    Serial.println("Cannot reach server.");
    Serial.println("   Check SERVER_HOST is your laptop's hotspot IP.");
    Serial.println("   Check GreenField is running with --live --host 0.0.0.0");
    return;
  }

  // HTTP/1.0 avoids chunked transfer encoding
  client.println("POST " + String(SERVER_PATH) + " HTTP/1.0");
  client.println("Host: " + String(SERVER_HOST));
  client.println("Content-Type: application/json");
  client.println("X-API-Key: " SENSOR_KEY);
  client.println("Connection: close");
  client.print("Content-Length: ");
  client.println(body.length());
  client.println();
  client.print(body);

  // Wait for response
  unsigned long t = millis();
  while (client.available() == 0 && millis() - t < 5000);

  if (client.available()) {
    String status = client.readStringUntil('\n');
    Serial.print("Server: ");
    Serial.println(status);
    if (status.indexOf("201") > 0) {
      Serial.println("Reading accepted.");
    } else {
      Serial.println("Unexpected response, check backend logs.");
    }
  } else {
    Serial.println("No response from server (timeout).");
  }

  client.stop();
}

void setup() {
  Serial.begin(9600);
  uv.begin(VEML6070_1_T);  // pass in the integration time constant for light
  while (!Serial && millis() < 3000);

  pinMode(SOIL_POWER, OUTPUT);
  digitalWrite(SOIL_POWER, LOW);

  connectWiFi();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
    delay(5000);
    return;
  }

  if (millis() - lastSendTime >= SEND_INTERVAL) {
    lastSendTime = millis();
    int moisture = readSoil();
    int light = uv.readUV();
    postReading(moisture, light);
  }
}
