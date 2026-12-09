// números escritos y en cifra se aceptan entre sí: "8" empata con "ocho" y al revés
var NUM = {
  "1": "uno", "2": "dos", "3": "tres", "4": "cuatro", "5": "cinco", "6": "seis",
  "7": "siete", "8": "ocho", "9": "nueve", "10": "diez", "11": "once", "12": "doce",
  "13": "trece", "14": "catorce", "15": "quince", "16": "dieciseis", "17": "diecisiete",
  "18": "dieciocho", "19": "diecinueve", "20": "veinte"
};
var NUMR = {};
for (var nk in NUM) NUMR[NUM[nk]] = nk;

function alts(w) {
  if (NUM[w]) return [w, NUM[w]];
  if (NUMR[w]) return [w, NUMR[w]];
  return [w];
}

// todas las palabras de la búsqueda deben aparecer; cada una vale por sus grafías
function hasAll(qw, text) {
  var t = "-" + slugify(text) + "-";
  for (var i = 0; i < qw.length; i++) {
    var a = alts(qw[i]);
    var ok = false;
    for (var j = 0; j < a.length; j++) {
      if (t.indexOf("-" + a[j]) >= 0) { ok = true; break; }
    }
    if (!ok) return false;
  }
  return qw.length > 0;
}