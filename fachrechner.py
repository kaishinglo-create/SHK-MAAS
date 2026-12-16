"""Lokale Vorplanung. Ergebnisse benötigen fachliche Prüfung vor Ausführung."""
import math

# Schlüssel, Anzeige und Eingabeeinheiten sind Teil der lokalen API.
CATALOG = {
 "heizlast": ("Heizlast überschlägig", "transmission_W ventilation_W"),
 "transmission": ("Transmissionswärme", "area_m2 u_W_m2K delta_K"),
 "lueftung": ("Lüftungswärme", "volume_m3 air_changes_h delta_K"),
 "raum": ("Raumvolumen", "length_m width_m height_m"),
 "fussboden": ("Fußbodenheizung Leistungsbedarf", "area_m2 heat_W_m2"),
 "heizkoerper": ("Heizkörper Temperaturkorrektur", "nominal_W delta_K nominal_delta_K exponent"),
 "wp": ("Wärmepumpen Strombedarf", "heat_kWh jaz"),
 "cop": ("COP aus Messwerten", "heat_kW electric_kW"),
 "kosten": ("Betriebskosten", "energy_kWh price_EUR_kWh"),
 "wasser": ("Wasserwärmebedarf", "litres delta_K"),
 "abgleich": ("Heizkreis Volumenstrom", "power_W delta_K"),
 "rohr": ("Rohr Innendurchmesser", "flow_m3_h velocity_m_s"),
 "druck": ("Rohr Druckverlust Darcy", "length_m diameter_mm velocity_m_s density_kg_m3 friction"),
 "pumpe": ("Pumpenleistung", "flow_m3_h pressure_kPa efficiency"),
 "puffer": ("Puffervolumen", "energy_kWh delta_K"),
 "pufferenergie": ("Pufferspeicher Energie", "litres delta_K"),
 "pv": ("PV Jahresertrag", "power_kWp yield_kWh_kWp"),
 "pvmodule": ("PV Modulleistung", "modules module_W"),
 "solar": ("Solarthermie Ertrag", "area_m2 irradiation_kWh_m2 efficiency"),
 "schall": ("Schall im Freifeld näherungsweise", "level_dB distance_m reference_m"),
 "klima": ("Kühllast überschlägig", "area_m2 cooling_W_m2"),
 "luft": ("Luftvolumenstrom", "volume_m3 air_changes_h"),
 "trinkwasser": ("Wasserverbrauch", "persons litres_person_day days"),
 "rohrinhalt": ("Rohrinhalt", "length_m diameter_mm"),
 "daemmung": ("Dämmung ebene Fläche", "area_m2 conductivity_W_mK thickness_mm delta_K"),
 "flaeche": ("Rechteckfläche", "length_m width_m"),
 "wand": ("Wandfläche netto", "perimeter_m height_m openings_m2"),
 "estrich": ("Volumen mit Zuschlag", "area_m2 thickness_mm waste_percent"),
 "druckhoehe": ("Statischer Druck Wasser", "height_m"),
 "leistung": ("Elektrische Leistung", "voltage_V current_A power_factor"),
 "energie": ("Energie aus Leistung", "power_kW hours"),
 "foerderung": ("Förderbetrag Szenario", "eligible_EUR percent"),
 "amortisation": ("Einfache Amortisation", "investment_EUR annual_savings_EUR"),
 "verbrauch": ("Verbrauchsdifferenz", "previous_kWh current_kWh"),
 "nebenkosten": ("Nebenkosten nach Fläche", "cost_EUR total_m2 unit_m2"),
 "heizkosten": ("Heizkosten Verteilung Szenario", "cost_EUR base_percent total_m2 unit_m2 total_units unit_units"),
 "differenzdruck": ("Druckreserve", "available_kPa required_kPa"),
 "mischung": ("Mischtemperatur Wasser", "hot_C cold_C hot_l cold_l"),
 "ausdehnung": ("Ausdehnungsvolumen", "volume_l expansion_percent"),
 "nachkalkulation": ("Projektergebnis", "revenue_EUR material_EUR labour_hours hourly_cost_EUR other_EUR"),
 "angebot": ("Angebot mit Aufschlag", "cost_EUR markup_percent"),
 "marge": ("Verkaufspreis Zielmarge", "cost_EUR margin_percent"),
 "fahrten": ("Fahrtkosten", "distance_km rate_EUR_km"),
 "stunden": ("Arbeitsstunden netto", "minutes break_minutes"),
 "volumenstrom_l": ("Volumenstrom Liter je Minute", "volume_l minutes"),
 "duschwasser": ("Duschwasserbedarf", "flow_l_min minutes users"),
 "wp_kosten": ("Wärmepumpen Betriebskosten", "heat_kWh jaz price_EUR_kWh"),
 "schallsumme": ("Zwei unabhängige Schallquellen", "level1_dB level2_dB"),
 "quadrat": ("Kreisfläche", "diameter_mm"),
 "waermestrom": ("Wärmeübertragung Fläche", "area_m2 u_W_m2K delta_K"),
 "volumen": ("Quader Volumen", "length_m width_m height_m"),
}

def calculate(key, inputs):
    if key not in CATALOG or not isinstance(inputs,dict):
        raise ValueError("Unbekannter Rechner.")
    names=CATALOG[key][1].split()
    try:
        values=[float(inputs[n]) for n in names]
    except (ValueError,TypeError,KeyError,OverflowError):
        raise ValueError("Alle Eingabewerte sind erforderlich.") from None
    if any(not math.isfinite(v) or abs(v)>1e12 for v in values):
        raise ValueError("Ungültiger Zahlenwert.")
    for n,v in zip(names,values):
        if not n.endswith('_C') and v<0:
            raise ValueError("Negative Werte sind hier nicht zulässig.")
    a=values
    try:
        if key=="heizlast": result=a[0]+a[1]; unit="W"
        elif key in ("transmission","waermestrom"): result=a[0]*a[1]*a[2]; unit="W"
        elif key=="lueftung": result=0.34*a[0]*a[1]*a[2]; unit="W"
        elif key in ("raum","volumen"): result=a[0]*a[1]*a[2]; unit="m³"
        elif key in ("fussboden","flaeche"): result=a[0]*a[1]; unit="W" if key=="fussboden" else "m²"
        elif key=="heizkoerper": result=a[0]*(a[1]/a[2])**a[3]; unit="W"
        elif key=="wp": result=a[0]/a[1]; unit="kWh"
        elif key=="cop": result=a[0]/a[1]; unit="COP"
        elif key in ("kosten","pv","pvmodule","trinkwasser","fahrten","energie"): result=math.prod(a); unit={"kosten":"€","pv":"kWh","pvmodule":"W","trinkwasser":"l","fahrten":"€","energie":"kWh"}[key]
        elif key in ("wasser","pufferenergie"): result=0.001163*a[0]*a[1]; unit="kWh"
        elif key=="abgleich": result=a[0]/(1.163*a[1]); unit="l/h"
        elif key=="rohr": result=1000*math.sqrt(4*a[0]/(3600*math.pi*a[1])); unit="mm"
        elif key=="druck": result=a[4]*(a[0]/(a[1]/1000))*a[3]*a[2]**2/2/1000; unit="kPa"
        elif key=="pumpe":
            if not 0<a[2]<=1: raise ValueError("Wirkungsgrad muss zwischen 0 und 1 liegen.")
            result=a[0]*a[1]/(3.6*a[2]); unit="W"
        elif key=="puffer": result=a[0]/(0.001163*a[1]); unit="l"
        elif key=="solar": result=a[0]*a[1]*a[2]; unit="kWh"
        elif key=="schall": result=a[0]-20*math.log10(a[1]/a[2]); unit="dB"
        elif key in ("klima","luft"): result=a[0]*a[1]; unit="W" if key=="klima" else "m³/h"
        elif key=="rohrinhalt": result=math.pi*(a[1]/2000)**2*a[0]*1000; unit="l"
        elif key=="daemmung": result=a[0]*a[1]*a[3]/(a[2]/1000); unit="W"
        elif key=="wand": result=a[0]*a[1]-a[2]; unit="m²"
        elif key=="estrich": result=a[0]*a[1]/1000*(1+a[2]/100); unit="m³"
        elif key=="druckhoehe": result=1000*9.81*a[0]/1000; unit="kPa"
        elif key=="leistung":
            if a[2]>1: raise ValueError("Leistungsfaktor höchstens 1.")
            result=math.prod(a); unit="W"
        elif key=="foerderung":
            if a[1]>100: raise ValueError("Prozent höchstens 100.")
            result=a[0]*a[1]/100; unit="€"
        elif key=="amortisation": result=a[0]/a[1]; unit="Jahre"
        elif key in ("verbrauch","differenzdruck"): result=a[1]-a[0] if key=="verbrauch" else a[0]-a[1]; unit="kWh" if key=="verbrauch" else "kPa"
        elif key=="nebenkosten": result=a[0]*a[2]/a[1]; unit="€"
        elif key=="heizkosten":
            if a[1]>100 or a[3]>a[2] or a[5]>a[4]: raise ValueError("Verteilung prüfen.")
            result=a[0]*(a[1]/100*a[3]/a[2]+(1-a[1]/100)*a[5]/a[4]); unit="€"
        elif key=="mischung": result=(a[0]*a[2]+a[1]*a[3])/(a[2]+a[3]); unit="°C"
        elif key=="ausdehnung": result=a[0]*a[1]/100; unit="l"
        elif key=="nachkalkulation": result=a[0]-a[1]-a[2]*a[3]-a[4]; unit="€"
        elif key=="angebot": result=a[0]*(1+a[1]/100); unit="€"
        elif key=="marge": result=a[0]/(1-a[1]/100); unit="€"
        elif key=="stunden": result=(a[0]-a[1])/60; unit="h"
        elif key=="volumenstrom_l": result=a[0]/a[1]; unit="l/min"
        elif key=="duschwasser": result=math.prod(a); unit="l"
        elif key=="wp_kosten": result=a[0]/a[1]*a[2]; unit="€"
        elif key=="schallsumme": result=10*math.log10(sum(10**(x/10) for x in a)); unit="dB"
        elif key=="quadrat": result=math.pi*(a[0]/2000)**2; unit="m²"
        else: raise ValueError("Rechner nicht implementiert.")
        if not math.isfinite(result): raise ValueError("Ergebnis außerhalb des Bereichs.")
    except (ZeroDivisionError,OverflowError,TypeError):
        raise ValueError("Eingaben oder Divisor prüfen.") from None
    if result<0 and key not in ("verbrauch","differenzdruck","nachkalkulation","schall"):
        raise ValueError("Eingaben ergeben einen negativen Wert.")
    return {"value":round(result,4),"unit":unit,"notice":"Vorplanung. Normen, Herstellerdaten und Randbedingungen fachlich prüfen."}
