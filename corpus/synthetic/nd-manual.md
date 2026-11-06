---
id: nd-manual
title: ND Drives, Commissioning and Fault Guide
doc_type: manual
visibility: all
version: 2.8
product_line: Drives
summary: Wiring rules, quick commissioning, fault codes with remedies, firmware update and storage rules for ND-300 and ND-500 drives.
---
SYNTHETIC DOCUMENT. Fictional manual written for a prototype. Do not use it to operate real equipment.

## 1. Wiring rules
1. Use a shielded motor cable and connect the shield at both ends with a 360 degree clamp.
2. Keep the motor cable at least 200 mm away from signal cables, and cross them at 90 degrees.
3. Connect the protective earth first. Wait 5 minutes after switching off the supply before touching any terminal, because the DC bus stays charged.
4. Do not fit a contactor between the drive and the motor unless the drive is stopped first.
5. For the maximum motor cable lengths, see the product data sheet.

## 2. Quick commissioning
1. Enter the motor nameplate data: rated power, voltage, current, frequency and speed.
2. Run the motor ID run (auto-tune) with the motor uncoupled if possible, otherwise at a standstill with the load connected.
3. Set the acceleration ramp and the deceleration ramp. The factory default is 10 seconds for both.
4. Set the minimum and maximum frequency. For pumps, do not set a minimum below 25 Hz without checking the pump minimum flow.
5. Check the direction of rotation with a short jog. Swap two motor phases if it is wrong.
6. Save the parameter set and note the firmware version in the commissioning record.

## 3. Fault codes
| Code | Meaning | Typical cause and remedy |
|---|---|---|
| F001 | DC bus overvoltage | Deceleration ramp too short. Lengthen the ramp or fit a braking resistor |
| F002 | Output overcurrent | Short circuit, locked rotor or ramp too short. Check the motor, cable and mechanics |
| F003 | Heatsink overtemperature (above 90 °C) | Blocked heatsink, failed fan, high ambient. Clean the heatsink, check the fan, improve the cooling |
| F004 | Motor thermal overload | Motor overloaded or wrong nameplate data. Check the load and the settings |
| F007 | Earth fault | Damaged motor cable or motor winding. Measure the insulation resistance |
| F012 | DC bus undervoltage | Supply dip or missing phase. Check the supply |
| F020 | Fieldbus communication lost | Cable fault, master stopped or firmware 3.2.x. See Service Bulletin SB-2025-07 |
| F031 | Safe Torque Off active or inputs mismatched | Check the STO wiring and the safety relay |

## 4. Resolving F003 overtemperature
1. Stop the drive and isolate it from the supply. Wait 5 minutes.
2. Check that the cabinet or room ventilation is not blocked, and that the ambient temperature is below 40 °C or the drive is derated.
3. Clean the heatsink and the fan with dry compressed air at low pressure.
4. Check that the cooling fan turns freely. Replace fan kit ND-FAN-300 if it does not.
5. Restart and watch the heatsink temperature on the keypad. If F003 returns within an hour under normal load, contact service.

## 5. Updating the firmware
1. Download the firmware from the Norvane service portal and check its checksum.
2. Connect the ND-Tool to the USB port on the keypad slot.
3. Back up the parameters before the update.
4. Run the update and do not remove the power during the transfer.
5. Restore the parameters if necessary and check the fieldbus connection.
A failed transfer must be repeated. The drive keeps its bootloader and cannot be damaged by an interrupted update.

## 6. Storage and capacitor reforming
If a drive was stored without power for more than 12 months, reform the DC bus capacitors before putting it to work. Supply the drive at 50% voltage for one hour, then at 75% for one hour, then at full voltage for one hour.

## 7. Maintenance
Check and clean the heatsink every 12 months in dusty environments. Replace the cooling fan every 5 years. Replace the DC bus capacitors after 10 years of operation.
