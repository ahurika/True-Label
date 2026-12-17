import { z } from 'zod';

export const ExtractionSchema = z.object({
  registrationNumber: z.string().default(''),
  brandName: z.string().default(''),
  productName: z.string().default(''),
  manufacturer: z.string().default(''),
  applicant: z.string().default(''),
  countryOfManufacture: z.string().default(''),
  batchNumber: z.string().default(''),
  manufactureDate: z.string().default(''),
  expiryDate: z.string().default(''),
  activeIngredients: z.string().default(''),
  strength: z.string().default(''),
  dosageForm: z.string().default(''),
  printedDirections: z.string().default(''),
  barcodeData: z.string().default(''),
  serialNumber: z.string().default(''),
  confidenceScore: z.number().min(0).max(1).optional(),
  category: z.enum([
    'medicine',
    'food',
    'beverage',
    'water',
    'cosmetic',
    'toothpaste',
    'device',
    'herbal',
    'household',
    'other',
  ]).default('food'),
});

export type ExtractedPackData = z.infer<typeof ExtractionSchema>;

export function classifyProductCategory(text: string): ExtractedPackData['category'] {
  const normalized = text.toLowerCase();

  if (
    /\b(medicine|medicinal|pharmaceutical|tablet|capsule|dosage|dose|injection|suppository|paracetamol|acetaminophen|amoxicillin|ibuprofen|antibiotic)\b/.test(
      normalized
    )
  ) {
    return 'medicine';
  }
  if (/\b(bottled water|drinking water|table water|mineral water|spring water)\b/.test(normalized)) {
    return 'water';
  }
  if (
    /\b(beverage|drink|juice|soda|soft drink|energy drink|malt|cola|carbonated|tea|coffee)\b/.test(
      normalized
    )
  ) {
    return 'beverage';
  }
  if (
    /\b(food|semovita|flour|cereal|rice|pasta|noodles|biscuit|cookie|snack|milk|tomato paste|cooking oil|seasoning|sauce|sugar|salt|garri|beans|chocolate)\b/.test(
      normalized
    )
  ) {
    return 'food';
  }
  return 'other';
}

/**
 * Heuristic/Regex extractor that analyzes OCR text to extract structured pack fields
 */
export function parsePackText(ocrText: string): ExtractedPackData {
  // 0. If input is a valid JSON string (e.g. from Gemini Vision API), parse directly
  try {
    let jsonStr = ocrText.trim();
    if (jsonStr.startsWith('```json')) {
      jsonStr = jsonStr.replace(/^```json\s*/, '').replace(/\s*```$/, '');
    } else if (jsonStr.startsWith('```')) {
      jsonStr = jsonStr.replace(/^```\s*/, '').replace(/\s*```$/, '');
    }
    if (jsonStr.startsWith('{') && jsonStr.endsWith('}')) {
      const parsedObj = JSON.parse(jsonStr);
      if (parsedObj && typeof parsedObj === 'object') {
        const validated = ExtractionSchema.safeParse(parsedObj);
        if (validated.success) {
          const fields = validated.data;
          return {
            ...fields,
            category: classifyProductCategory(
              [
                fields.brandName,
                fields.productName,
                fields.manufacturer,
                fields.activeIngredients,
                fields.dosageForm,
                fields.printedDirections,
              ].join(' ')
            ),
          };
        }
      }
    }
  } catch {
    // If not valid JSON, proceed with heuristic regex extraction below
  }

  const clean = ocrText.replace(/\r\n/g, '\n');
  const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);

  let regNo = '';
  let brand = '';
  let prodName = '';
  let maker = '';
  let batch = '';
  let expiry = '';
  let activeIng = '';
  let strength = '';
  let category: ExtractedPackData['category'] = 'other';

  // 1. Look for NAFDAC Reg No pattern (e.g. 01-0812, A0-1234, 04-1234, NAFDAC REG NO: 04-1234)
  const regPattern = /(?:NAFDAC\s*(?:REG(?:ISTRATION)?\.?\s*(?:NO\.?|NUM(?:BER)?\.?)?)?[:\s-]*)?([A-Za-z0-9]{2}\s*[-–]\s*[A-Za-z0-9]{4,5})/i;
  const regMatch = clean.match(regPattern);
  if (regMatch && regMatch[1]) {
    regNo = regMatch[1].replace(/\s+/g, '').replace('–', '-').toUpperCase();
  }

  // 2. Look for batch number
  const batchPattern = /(?:BATCH|LOT|B\.NO|B\/N)[:\s.]+([A-Za-z0-9\-_]+)/i;
  const batchMatch = clean.match(batchPattern);
  if (batchMatch && batchMatch[1]) {
    batch = batchMatch[1].trim();
  }

  // 3. Look for expiry date
  const expPattern = /(?:EXP(?:IRY)?|BEST\s*BEFORE|BB|EXP\.?\s*DATE)[:\s.]+([A-Za-z0-9\/\-\.]+)/i;
  const expMatch = clean.match(expPattern);
  if (expMatch && expMatch[1]) {
    expiry = expMatch[1].trim();
  }

  // 4. Look for medicine cues (e.g. tablet, capsule, syrup, mg, paracetamol)
  if (/paracetamol|amoxicillin|tablet|capsule|syrup|suspension|\bmg\b|\bml\b/i.test(clean)) {
    category = 'medicine';
    const strengthMatch = clean.match(/(\d+\s*(?:mg|g|ml|mcg))/i);
    if (strengthMatch && strengthMatch[1]) {
      strength = strengthMatch[1].trim();
    }
    if (/paracetamol/i.test(clean)) {
      activeIng = 'Paracetamol';
      prodName = `Paracetamol ${strength || ''} Tablets`.replace(/\s+/g, ' ').trim();
    } else if (/amoxicillin/i.test(clean)) {
      activeIng = 'Amoxicillin Trihydrate';
      prodName = `Amoxicillin ${strength || ''}`.trim();
    }
    if (/\bemzor\b/i.test(clean)) {
      brand = 'Emzor';
      maker = 'Emzor Pharmaceutical Industries Ltd';
    } else if (/\bbeecham\b/i.test(clean)) {
      brand = 'Beecham';
      maker = 'GlaxoSmithKline Nigeria Plc';
    }
  } else if (/golden\s*penny|semovita/i.test(clean)) {
    category = 'food';
    if (/golden\s*penny/i.test(clean)) brand = 'Golden Penny';
    if (/semovita/i.test(clean)) prodName = 'Semovita (Fortified Wheat Flour)';
    if (/flour\s*mills/i.test(clean)) maker = 'Flour Mills of Nigeria Plc';
  } else if (/\bpeak\b.*milk|milk.*\bpeak\b/i.test(clean)) {
    category = 'food';
    brand = 'Peak';
    prodName = 'Full Cream Evaporated Milk';
  } else if (/\bgino\b/i.test(clean)) {
    category = 'food';
    brand = 'Gino';
    if (/tomato/i.test(clean)) prodName = 'Tomato Paste';
  }

  // Fallback line extraction only when specific known tokens weren't matched
  if (!brand && lines.length > 0 && lines[0]) {
    brand = lines[0];
  }
  if (!prodName && lines.length > 1 && lines[1]) {
    prodName = lines[1];
  }
  if (!maker && lines.length > 2 && lines[2]) {
    maker = lines[2];
  }

  category = classifyProductCategory(clean);

  return {
    registrationNumber: regNo,
    brandName: brand,
    productName: prodName,
    manufacturer: maker,
    applicant: '',
    countryOfManufacture: '',
    batchNumber: batch,
    manufactureDate: '',
    expiryDate: expiry,
    activeIngredients: activeIng,
    strength,
    dosageForm: '',
    printedDirections: '',
    barcodeData: '',
    serialNumber: '',
    category,
  };
}
