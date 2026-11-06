---
id: nd-datasheet
title: ND Series Variable Frequency Drives, Product Data Sheet
doc_type: product_sheet
visibility: all
version: 2026-01
product_line: Drives
summary: Power ranges, overload ratings, ambient limits, cable lengths and fieldbus options for ND-300 and ND-500 drives.
---
SYNTHETIC DOCUMENT. Norvane Industrial Group is a fictional company and all data is invented for a prototype.

## 1. Range overview
ND drives control the speed of three-phase induction motors. ND-300 covers 0.75 to 75 kW. ND-500 covers 90 to 315 kW. Both have built-in pump and fan functions, an integrated EMC filter and Safe Torque Off (STO) to SIL 3. A drive fitted to a pump or fan typically cuts energy use by 20 to 30% compared with throttle control, depending on the load profile.

## 2. Technical data
| Parameter | ND-300 | ND-500 |
|---|---|---|
| Power range | 0.75 to 75 kW | 90 to 315 kW |
| Supply voltage | 380 to 480 V, 50/60 Hz | 380 to 480 V, 50/60 Hz |
| Output frequency | 0 to 400 Hz | 0 to 400 Hz |
| Overload, heavy duty | 150% for 60 s | 150% for 60 s |
| Overload, normal duty | 110% for 60 s | 110% for 60 s |
| Enclosure | IP20 or IP55 | IP21 or IP54 |
| Ambient temperature | -10 to +50 °C, derate 2% per °C above 40 °C | -10 to +50 °C, derate 2% per °C above 40 °C |
| Default switching frequency | 4 kHz | 2 kHz |
| Maximum altitude without derating | 1,000 m | 1,000 m |

## 3. Motor cable length
The maximum shielded motor cable length is 100 m without an output filter. With a dU/dt filter the limit is 300 m. For longer cables a sine filter is required, and the sales team must ask the engineering desk to confirm the design.

## 4. Fieldbus and options
Fieldbus modules ND-FB-PN (PROFINET), ND-FB-EI (EtherNet/IP) and ND-FB-MT (Modbus TCP) fit in the option slot. Other options are a braking chopper for ND-300 above 22 kW, a keypad with Bluetooth, and a Norvane Connect gateway.

## 5. Firmware
Current firmware is 3.4.1. Firmware 3.2.x has a known fieldbus problem described in Service Bulletin SB-2025-07. Drives delivered before 1 March 2025 may carry 3.2.x.

## 6. Standards
CE marked to the Low Voltage Directive and EMC Directive. Category C2 emissions with the internal filter. Safe Torque Off to EN 61800-5-2.
