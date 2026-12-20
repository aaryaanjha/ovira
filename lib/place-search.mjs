// Normalises a typed place name for the area finder ("Vill. Patla, Distt Ghaziabad" -> "patla ghaziabad").
// Its own tiny module so the browser bundle does not pull in the district data.
export const cleanPlace = text => String(text || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
 .replace(/\b(district|distt?|tehsil|village|gaon|vill|city)\b\.?/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

