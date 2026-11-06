---
id: nc-manual
title: NC Compressors, Operation and Maintenance Manual
doc_type: manual
visibility: all
version: 3.6
product_line: Compressors
summary: Installation requirements, service intervals, controller alarm codes and troubleshooting for NC-37 and NC-90 compressors.
---
SYNTHETIC DOCUMENT. Fictional manual written for a prototype. Do not use it to operate real equipment.

## 1. Installation requirements
1. Install the compressor in a clean, dry, frost-free room on a level floor. No anchoring is needed on a flat concrete floor.
2. Leave at least one metre of free space on all sides, and 1.5 metres above the unit.
3. Provide ventilation airflow of 1.4 m³/s for NC-37 and 3.0 m³/s for NC-90. If the hot cooling air is ducted, keep the pressure drop in the duct below 30 Pa, or fit a duct fan.
4. Ambient temperature must stay between +1 °C and +46 °C. Above 46 °C the unit can stop on high temperature.
5. Connect the air outlet through a flexible hose or expansion joint so that pipe loads do not reach the unit.

## 2. Starting the compressor
1. Check the oil level in the sight glass. It must be between the minimum and maximum marks with the unit stopped for at least 10 minutes.
2. Switch on the supply and check that no alarm is shown on the NC-Control display.
3. Check the phase sequence. The controller shows E501 if two phases are swapped. Swap two phases at the incoming supply, never inside the unit.
4. Press the green start button. The unit loads after the motor reaches full speed.
5. Check the discharge pressure and temperature after 15 minutes. Normal discharge temperature is 70 to 95 °C.

## 3. Service schedule
| Interval | Action |
|---|---|
| Daily | Check the display for alarms, check the oil level, drain condensate from the receiver |
| Every 2,000 hours | Replace the air filter and the oil filter, clean the cooler fins |
| Every 4,000 hours | Replace the oil separator element and check the safety valve |
| Every 8,000 hours | Change the oil, with SynLube 8000 synthetic oil. With MinLube 4000 mineral oil, change every 4,000 hours |
| Every 24,000 hours | Replace the motor bearings and the drive coupling |
| Every 40,000 hours | Overhaul the airend |

The controller shows warning W401 when a service is due within 100 hours. Resetting the countdown without doing the service is not allowed.

## 4. Replacing the oil filter and air filter
1. Stop the compressor, press the emergency stop and isolate it from the supply. Lock out the supply.
2. Wait at least 10 minutes and make sure the internal pressure is zero. The pressure gauge must read 0 bar.
3. Open the service panel and remove the air filter element. Fit the new element and check that the seal sits correctly.
4. Unscrew the oil filter with a strap wrench. Wet the seal of the new filter with a little oil and tighten it by hand, then a further half turn.
5. Close the panel, reset the service countdown and start the compressor. Check for oil leaks at the filter.

## 5. Controller alarm codes
| Code | Meaning | Action |
|---|---|---|
| W101 | Discharge temperature above 100 °C | Check the oil level, clean the cooler, check the ventilation |
| E101 | Discharge temperature above 110 °C, unit stopped | As W101. Let the unit cool before restart |
| E205 | Oil level or oil pressure too low | Check the oil level and look for leaks. Do not restart if oil is missing |
| E210 | Oil separator differential pressure above 0.8 bar | Replace the oil separator element |
| E301 | Motor overload | Check the supply voltage, the motor and the airend for blocking |
| E501 | Phase sequence error | Swap two phases at the incoming supply |
| E601 | Emergency stop active | Release the emergency stop and acknowledge on the display |
| W401 | Service due within 100 hours | Plan the service |

## 6. Troubleshooting
| Symptom | Likely cause | Action |
|---|---|---|
| High discharge temperature | Dirty cooler, low oil, blocked ventilation, failed thermostatic valve | Clean the cooler fins, top up the oil, check the airflow, replace the thermostatic valve |
| Low air delivery | Clogged air filter, leaks in the network, pressure setting too low | Replace the filter, check the network for leaks, review the setpoints |
| Oil in the air line | Separator element worn, oil level too high | Replace the separator, correct the oil level |
| Frequent loading and unloading | Receiver too small, pressure band too narrow | Add receiver volume, widen the pressure band |
| Unit does not start | Emergency stop, phase error, thermal overload | Read the display and clear the alarm shown |

## 7. Safety instructions
Never open any part of the air system while it is under pressure. Hot parts such as the airend and the oil separator can exceed 90 °C. The safety valve must never be adjusted or blocked. After any work on the pressure system, test the safety valve and record it in the logbook. Used oil must be disposed of by an approved waste handler.

## 8. Compressed air quality and condensate
Condensate contains oil and must be treated in an oil-water separator before it enters the drain. Drain the receiver daily if there is no automatic drain.
