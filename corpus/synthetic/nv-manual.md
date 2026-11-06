---
id: nv-manual
title: NV Valves and Actuators, Installation and Maintenance Manual
doc_type: manual
visibility: all
version: 2.2
product_line: Valves & actuators
summary: Installation, actuator calibration, LED fault codes, gland leakage and torque values for NV-B, NV-G and NV-A.
---
SYNTHETIC DOCUMENT. Fictional manual written for a prototype. Do not use it to operate real equipment.

## 1. Installation of valves
1. Flush the pipe before fitting a valve, because weld spatter and debris damage the seats.
2. Fit an NV-G butterfly valve with the disc slightly open while tightening the flange bolts crosswise, then close and open the valve to check that the disc is free.
3. Do not use the valve as an end-of-line shut-off unless it is rated for it. For dead-end service, fit a blind flange downstream.
4. Install the valve with the stem horizontal or upwards for liquids that carry solids.

## 2. Mounting the actuator
1. Check that the valve and the actuator are both in the same position, either closed or open.
2. Fit the mounting bracket and the coupling and tighten the screws.
3. Connect the supply and signal cables through glands rated for IP67 and close the cover.
4. Calibrate the end positions as described in section 3.

## 3. Calibrating the end positions of NV-A
1. Move the actuator to about the middle position with the handwheel.
2. Hold the CAL button for 5 seconds until the LED flashes green.
3. The actuator drives to the closed position and then to the open position and stores both.
4. The LED turns steady green when the calibration is complete.
If the LED turns red during calibration, the valve is blocked or the torque is too high. Check the valve with the handwheel before repeating.

## 4. Actuator LED codes
| LED | Meaning | Action |
|---|---|---|
| Steady green | Normal | None |
| Flashing green | Calibration in progress | Wait for completion |
| Red, 2 flashes | Torque limit exceeded while closing | Valve blocked or scaled. Check with the handwheel, clean the valve, recalibrate |
| Red, 3 flashes | Motor overtemperature | Reduce the switching rate. Wait for the motor to cool |
| Red, 4 flashes | Position sensor fault | Recalibrate. If the fault returns, replace the actuator |
| Red, 5 flashes | Supply voltage out of range | Check the supply |

## 5. Gland leakage
1. If liquid appears at the stem packing gland, tighten the gland nuts by one sixth of a turn at a time.
2. Do not overtighten, because the stem torque rises and the actuator may reach its torque limit.
3. If tightening does not stop the leak, replace the packing with gland kit NV-GS. Isolate the line and relieve pressure first.

## 6. Valve torque values at 16 bar differential pressure
| Valve | Torque to close |
|---|---|
| NV-B DN50 | 18 Nm |
| NV-B DN100 | 54 Nm |
| NV-B DN150 | 112 Nm |
| NV-G DN200 | 95 Nm |
| NV-G DN400 | 410 Nm |

## 7. Maintenance
Operate each valve fully open and closed at least once every 6 months to prevent seizing. Check the actuator cable glands and the cover seal every 12 months. NV-A actuators need no lubrication.

## 8. Fail-safe return
Fail-safe actuators drive to a set position when the supply fails. The supercapacitor holds enough charge for one stroke for 5 years. If a fail-safe actuator has been without power for more than 6 months, power it for 30 minutes before relying on the function.
