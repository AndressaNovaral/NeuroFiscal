// src/lib/xmlValidator.ts

export interface ValidationResult {
  isValid: boolean;
  message: string;
  details: {
    cnpjEmitente?: string;
    valorTotal?: number;
    modelo?: string;
    uf?: string;
    simulacaoTributaria?: {
      cenarioAtual: number;
      cenarioReforma: number;
      diferenca: number;
      economia: boolean;
    };
  };
  errors: string[];
  warnings: string[];
}

const ALIQUOTAS = {
  ICMS_MEDIO: 0.18,
  PIS_COFINS: 0.0925,
  IBS_REF: 0.179, 
  CBS_REF: 0.088
};

export const validateNFCOMXml = (xmlContent: string): ValidationResult => {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlContent, "text/xml");
  
  const errors: string[] = [];
  const warnings: string[] = [];
  
  const parseError = xmlDoc.getElementsByTagName("parsererror");
  if (parseError.length > 0) {
    return {
      isValid: false,
      message: "Arquivo XML inválido.",
      details: {},
      errors: ["Erro de leitura do XML."],
      warnings: []
    };
  }

  const ide = xmlDoc.getElementsByTagName("ide")[0];
  const emit = xmlDoc.getElementsByTagName("emit")[0];
  const total = xmlDoc.getElementsByTagName("total")[0];

  const modelo = ide?.getElementsByTagName("mod")[0]?.textContent || "";
  const tpAmb = ide?.getElementsByTagName("tpAmb")[0]?.textContent || ""; 
  const cnpj = emit?.getElementsByTagName("CNPJ")[0]?.textContent || "";
  const uf = emit?.getElementsByTagName("enderEmit")[0]?.getElementsByTagName("UF")[0]?.textContent || "";
  
  const vNFRaw = total?.getElementsByTagName("vNF")[0]?.textContent || "0";
  const valorTotal = parseFloat(vNFRaw);

  if (modelo !== "62") errors.push(`Modelo ${modelo} inválido. Esperado: 62 (NFCom).`);
  if (tpAmb === "2") warnings.push("Nota em ambiente de HOMOLOGAÇÃO.");
  if (valorTotal <= 0) errors.push("Valor total inválido.");

  // Lógica de Tax Transformation
  const cargaAtual = valorTotal * (ALIQUOTAS.ICMS_MEDIO + ALIQUOTAS.PIS_COFINS);
  
  const valorIBS = valorTotal * ALIQUOTAS.IBS_REF;
  const valorCBS = valorTotal * ALIQUOTAS.CBS_REF;
  const cargaReforma = valorIBS + valorCBS;

  const diferenca = cargaReforma - cargaAtual;

  const isValid = errors.length === 0;

  return {
    isValid,
    message: isValid ? "Validação Aprovada" : "Atenção Necessária",
    details: {
      cnpjEmitente: cnpj,
      valorTotal: valorTotal,
      modelo: modelo,
      uf: uf,
      simulacaoTributaria: {
        cenarioAtual: parseFloat(cargaAtual.toFixed(2)),
        cenarioReforma: parseFloat(cargaReforma.toFixed(2)),
        diferenca: parseFloat(Math.abs(diferenca).toFixed(2)),
        economia: diferenca < 0
      }
    },
    errors,
    warnings
  };
};