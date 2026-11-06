---
id: sizing-guide
title: Application and Sizing Guide
doc_type: guide
visibility: all
version: 2026-02
product_line: Company-wide
summary: How to size pumps, compressors, drives and valves, with worked examples and margins that engineers use.
---
SYNTHETIC DOCUMENT. Fictional guide for a prototype. For real projects, engineering must confirm the selection.

## 1. Sizing a pump
Hydraulic power in kW is 9.81 multiplied by flow in m³/s multiplied by head in m. Shaft power is the hydraulic power divided by the pump efficiency. Select the next standard motor size above the shaft power, with a margin of at least 10%.
Worked example: 45 m³/h at 120 m is 0.0125 m³/s. The hydraulic power is 14.7 kW. At 70% efficiency the shaft power is about 21 kW, so a 22 kW motor is needed. The matching model is NP-400-45/12.
Check the available NPSH on the suction side. It must exceed the pump NPSH required by at least 0.5 m. For liquids hotter than 80 °C, use the FKM seal.

## 2. Choosing between NP-200 and NP-400
Use NP-200 for high flow at moderate head, up to 220 m³/h and 90 m. Use NP-400 for pressure boosting at lower flow, up to 60 m³/h and 250 m. If the duty needs more than 60 m³/h at more than 90 m head, the range does not cover it with one pump, and engineering must propose parallel or series operation.

## 3. Sizing a compressor
Add up the air demand of all consumers at the working pressure, add 10% for leaks and 20% for growth, and choose a compressor whose free air delivery at that pressure covers the total. Do not load a compressor above 90% of its free air delivery. NC-37 is suitable for demand up to about 5.8 m³/min at 7.5 bar. NC-90 is suitable up to about 13.7 m³/min at 7.5 bar. For higher demand use two units. A VSD model is worth its price premium when demand varies by more than 30% across the day.
Add a receiver of at least 50 litres per m³/min of free air delivery for a fixed-speed unit.

## 4. Sizing a drive
Choose a drive whose rated output current is at least the motor rated current. For pumps and fans use normal duty (110% for 60 s). For conveyors, crushers and compressors with high starting torque use heavy duty (150% for 60 s), which needs one power size more in many cases. Derate 2% per °C above 40 °C ambient and by 1% per 100 m above 1,000 m altitude.

## 5. Sizing a valve
Choose the nominal size so that the flow velocity is between 1 and 3 m/s in liquid lines. For example, 120 m³/h at 2 m/s needs about DN150. Choose the pressure rating above the highest system pressure, and the seat material for the medium and temperature.

## 6. Choosing materials
Cast iron NP-200-CI is acceptable for pH 6 to 9 and clean water, glycol mixtures and light oils. Choose stainless for chlorides, acidic liquids and where rust particles would contaminate the process. Glycol mixtures up to 30% are fine with EPDM seals. For mineral oil use FKM seals.
