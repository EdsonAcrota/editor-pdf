"""Fragment retrieval with local Ollama embeddings. No persistent document index."""
import math
import ai_engine


def models():
    try:
        raw = ai_engine.ollama_tags()
    except ValueError:
        return []
    names = [entry["name"] for entry in raw if "embed" in entry.get("name", "").lower()
             and not ai_engine.ollama_cloud(entry)]
    return sorted(set(names), key=lambda name: (name != "embeddinggemma:latest", name))


def _normalize(vector):
    length = math.sqrt(sum(value * value for value in vector))
    if not length or not math.isfinite(length):
        raise ValueError("Ollama devolvió un vector vacío.")
    return [value / length for value in vector]


def search(model, query, chunks):
    if not isinstance(query, str) or not query.strip() or len(query) > 1800:
        raise ValueError("Escribe una consulta de hasta 1800 caracteres.")
    if not isinstance(chunks, list) or not 1 <= len(chunks) <= 160 or not all(
            isinstance(chunk, str) and 0 < len(chunk) <= 1500 for chunk in chunks):
        raise ValueError("Delimita la búsqueda a un intervalo más corto de páginas.")
    if model not in models():
        raise ValueError("Selecciona un modelo de embeddings local instalado en este equipo.")
    info = ai_engine.ollama_request("/api/show", {"model": model}, timeout=15)
    if (info.get("remote_model") or info.get("remote_host") or
            "embedding" not in info.get("capabilities", [])):
        raise ValueError("La búsqueda semántica requiere un modelo de embeddings local.")
    inputs = [query, *chunks]
    if model.startswith("nomic-embed"):
        inputs = ["search_query: " + query] + ["search_document: " + part for part in chunks]
    elif model.startswith("embeddinggemma"):
        inputs = ["task: search result | query: " + query] + ["title: none | text: " + part for part in chunks]
    vectors = []
    for offset in range(0, len(inputs), 12):
        batch = inputs[offset:offset + 12]
        result = ai_engine.ollama_request("/api/embed", {
            "model": model, "input": batch, "truncate": False, "keep_alive": "3m"
        })
        if len(result.get("embeddings", [])) != len(batch):
            raise ValueError("El modelo no devolvió todos los fragmentos. Prueba con otro.")
        vectors.extend(_normalize(v) for v in result["embeddings"])
    query_vector = vectors.pop(0)
    scores = [sum(x*y for x, y in zip(query_vector, vec, strict=True)) for vec in vectors]
    return [{"index": i, "score": round(scores[i], 4)}
            for i in sorted(range(len(scores)), key=lambda i: -scores[i])[:6]]
