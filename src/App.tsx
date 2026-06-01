import React, { useState } from 'react';
import './App.css';
import { FilePicker } from '@capawesome/capacitor-file-picker';

// Helper for decryption
function decodeBase64(base64: string) {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function encodeBase64(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decryptJSON(filename: string, content: string) {
  if (!content.match(/^[a-zA-Z0-9+/=]+$/) && content.includes("{")) {
    return content; // probably already JSON
  }
  const body = content.substring(16);
  const ls = (filename.length * 145) % 256;
  const decoded = decodeBase64(body);
  for (let i = 0; i < decoded.length; i++) {
    decoded[i] = decoded[i] ^ ls;
  }
  const decoder = new TextDecoder('utf-8');
  return decoder.decode(decoded);
}

function encryptJSON(filename: string, jsonString: string) {
  const headerBytes = "aGVhZGVyMTIzNDU2"; 
  const encoder = new TextEncoder();
  const bytes = encoder.encode(jsonString);
  const ls = (filename.length * 145) % 256;
  for(let i = 0; i < bytes.length; i++) {
    bytes[i] = bytes[i] ^ ls;
  }
  return headerBytes + encodeBase64(bytes);
}

interface TranslatableItem {
  path: string;
  original: string;
  translation: string;
}

function App() {
  const [files, setFiles] = useState<{name: string, content: string, parsed: any}[]>([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState<number | null>(null);
  const [items, setItems] = useState<TranslatableItem[]>([]);
  const [saving, setSaving] = useState(false);

  // Deep extract strings that look like Japanese
  const extractItems = (obj: any, path = "") => {
    let results: TranslatableItem[] = [];
    if (typeof obj === 'string') {
      if (/[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\uff00-\uffef\u4e00-\u9faf]/.test(obj)) {
        results.push({ path, original: obj, translation: obj });
      }
    } else if (Array.isArray(obj)) {
      obj.forEach((val, idx) => {
        results = results.concat(extractItems(val, `${path}[${idx}]`));
      });
    } else if (typeof obj === 'object' && obj !== null) {
      Object.keys(obj).forEach(key => {
        results = results.concat(extractItems(obj[key], `${path}.${key}`));
      });
    }
    return results;
  };

  const handlePickFiles = async () => {
    try {
      const result = await FilePicker.pickFiles({
        // @ts-ignore
        multiple: true,
        types: ['application/json', 'application/octet-stream', 'text/plain'],
        readData: true
      });
      
      const loadedFiles = result.files.map(f => {
        const decodedContent = f.data ? atob(f.data) : ""; // file-picker returns base64 data
        let contentStr = decodedContent;
        // The file data from file-picker might be base64 of the already base64 string
        // If the game data is base64, f.data is base64(base64_game_data).
        try {
           const decrypted = decryptJSON(f.name, contentStr);
           const parsed = JSON.parse(decrypted);
           return { name: f.name, content: decrypted, parsed };
        } catch(e) {
           console.error("Error parsing", f.name, e);
           return { name: f.name, content: "", parsed: null };
        }
      }).filter(f => f.parsed !== null);
      
      setFiles(loadedFiles);
      if(loadedFiles.length > 0) selectFile(0, loadedFiles[0]);
    } catch(e) {
      console.log("File pick cancelled or failed", e);
    }
  };

  // Alternative for web testing
  const handleWebFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if(!e.target.files) return;
    const promises = Array.from(e.target.files).map(file => {
      return new Promise<any>((resolve) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const content = ev.target?.result as string;
          try {
             const decrypted = decryptJSON(file.name, content);
             const parsed = JSON.parse(decrypted);
             resolve({ name: file.name, content: decrypted, parsed });
          } catch(err) {
             resolve({ name: file.name, content: "", parsed: null });
          }
        };
        reader.readAsText(file);
      });
    });

    Promise.all(promises).then(res => {
      const valid = res.filter(r => r.parsed !== null);
      setFiles(valid);
      if(valid.length > 0) selectFile(0, valid[0]);
    });
  };

  const selectFile = (index: number, fileObj: any) => {
    setSelectedFileIndex(index);
    setItems(extractItems(fileObj.parsed));
  };

  const handleTranslationChange = (idx: number, newText: string) => {
    const newItems = [...items];
    newItems[idx].translation = newText;
    setItems(newItems);
  };

  const applyTranslations = () => {
    if(selectedFileIndex === null) return;
    const file = files[selectedFileIndex];
    const newParsed = JSON.parse(JSON.stringify(file.parsed)); // deep copy

    items.forEach(item => {
      // safe eval-like assignment based on path
      let current = newParsed;
      const parts = item.path.match(/([^.\[\]]+)/g);
      if(parts) {
        for(let i=0; i<parts.length - 1; i++) {
          current = current[parts[i]];
        }
        current[parts[parts.length-1]] = item.translation;
      }
    });

    const newFiles = [...files];
    newFiles[selectedFileIndex].parsed = newParsed;
    setFiles(newFiles);
    alert("Translations applied to preview!");
  };

  const exportEncrypted = async () => {
    if(selectedFileIndex === null) return;
    setSaving(true);
    const file = files[selectedFileIndex];
    const jsonStr = JSON.stringify(file.parsed);
    const encrypted = encryptJSON(file.name, jsonStr);
    
    try {
      // In web, create download link
      const blob = new Blob([encrypted], {type: "text/plain;charset=utf-8"});
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
    } catch(e) {
      console.error(e);
    }
    setSaving(false);
  };

  return (
    <div className="app-container">
      <header>
        <h1>Translator Studio</h1>
        <p>Auto-Decrypt, Translate, & Build</p>
      </header>

      <div className="toolbar glass-panel">
        <button className="btn" onClick={handlePickFiles}>Load Files (Android)</button>
        <input type="file" multiple onChange={handleWebFileSelect} style={{color: 'white'}} />
        {selectedFileIndex !== null && (
          <>
            <button className="btn" onClick={applyTranslations} style={{background: '#2575fc'}}>Apply to Memory</button>
            <button className="btn" onClick={exportEncrypted} style={{background: '#00b894'}}>
              {saving ? 'Saving...' : 'Export Encrypted'}
            </button>
          </>
        )}
      </div>

      <div className="editor-container">
        <div className="glass-panel">
          <h2>Loaded Files</h2>
          <div className="file-list">
            {files.map((f, idx) => (
              <div 
                key={idx} 
                className={`file-item ${idx === selectedFileIndex ? 'active' : ''}`}
                onClick={() => selectFile(idx, f)}
              >
                <span>{f.name}</span>
                <small>{extractItems(f.parsed).length} lines</small>
              </div>
            ))}
            {files.length === 0 && <p style={{color: '#aaa'}}>No files loaded.</p>}
          </div>
        </div>

        <div className="glass-panel">
          <h2>Translations ({items.length})</h2>
          <div className="file-list" style={{maxHeight: '600px'}}>
            {items.map((item, idx) => (
              <div key={idx} className="translation-item">
                <p><strong>Original:</strong> {item.original}</p>
                <textarea 
                  value={item.translation}
                  onChange={(e) => handleTranslationChange(idx, e.target.value)}
                  placeholder="Translate here..."
                />
              </div>
            ))}
            {items.length === 0 && selectedFileIndex !== null && (
              <p style={{color: '#aaa'}}>No translatable strings found in this file.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
