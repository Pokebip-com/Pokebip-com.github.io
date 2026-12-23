// Exports the layers of masters/data/icons/"Modele Icone.psd" for masters/tools/build-icons.js.
//
// Run it once in Photoshop (File > Scripts > Browse...), and again each time the PSD changes.
// It writes masters/tools/icons/layers/*.png (one 128 x 128 PNG per layer, effects included, at its
// place on the canvas) and masters/tools/icons/layers/manifest.json (stacking order, default
// visibility). The two layers whose effects depend on the type of the sync pair are exported once
// per type, with the same Photoshop calls as the former MastersIcons.jsx:
//   - Cadre/Trainer/Cadre/type: color overlay of the type;
//   - Cadre/Pokemon/pokemonBG: fill color of the type.
// The PSD is closed without saving.

#target photoshop

(function () {
    var here = File($.fileName).parent;
    var psdFile = new File(here.fsName + "/../../data/icons/Modèle Icone.psd");
    var outDir = new Folder(here.fsName + "/layers");

    // Same colors as the former MastersIcons.jsx: ids of Move.type and Trainer.type.
    var TYPE_HEX = {
        1: "8a8584", 2: "c45658", 3: "4298bb", 4: "b0951a", 5: "4d8351", 6: "519ea3",
        7: "b66d42", 8: "834da1", 9: "9a5533", 10: "507af1", 11: "c8849e", 12: "799438",
        13: "8d7762", 14: "9c6897", 15: "0085a7", 16: "5b5a6b", 17: "69748b", 18: "eb85aa"
    };

    // Layers replaced by the images of the sync pair: only their place in the stack is kept.
    var SLOTS = {
        "Terastal/Pokemon Shot/pokemon-shot-128": "pokemonTera",
        "Cadre/Pokémon/Pokemon Icon/pokemon-shot-128": "pokemon",
        "Cadre/Trainer/Trainer-Shot/trainer-shot-128": "trainer"
    };

    // Layers exported once per type.
    var VARIANTS = {
        "Cadre/Trainer/Cadre/type": applyColorOverlay,
        "Cadre/Pokémon/pokemonBG": applySolidColor
    };

    if (!psdFile.exists) {
        alert("Modèle introuvable : " + psdFile.fsName);
        return;
    }

    var oldDialogs = app.displayDialogs;
    var oldUnits = app.preferences.rulerUnits;
    app.displayDialogs = DialogModes.NO;
    app.preferences.rulerUnits = Units.PIXELS;

    var doc = app.open(psdFile);

    try {
        if (!outDir.exists) outDir.create();
        var old = outDir.getFiles("*.png");
        for (var i = 0; i < old.length; i++) old[i].remove();

        var entries = [];
        collect(doc, [], true, entries);
        hideAll(doc);

        var manifest = [];
        for (var k = 0; k < entries.length; k++) {
            var e = entries[k];
            var item = { path: e.path, visible: e.visible, groupsVisible: e.groupsVisible };

            if (SLOTS[e.path]) {
                item.slot = SLOTS[e.path];
                manifest.push(item);
                continue;
            }

            var base = pad(k) + "_" + safeName(e.path);
            e.layer.visible = true;

            if (VARIANTS[e.path]) {
                item.variants = {};
                for (var t in TYPE_HEX) {
                    doc.activeLayer = e.layer;
                    VARIANTS[e.path](TYPE_HEX[t]);
                    e.layer.visible = true;
                    item.variants[t] = base + "@" + t + ".png";
                    exportPng(doc, new File(outDir.fsName + "/" + item.variants[t]));
                }
            } else {
                item.file = base + ".png";
                exportPng(doc, new File(outDir.fsName + "/" + item.file));
            }

            e.layer.visible = false;
            manifest.push(item);
        }

        writeManifest(new File(outDir.fsName + "/manifest.json"), doc, manifest);
    } finally {
        doc.close(SaveOptions.DONOTSAVECHANGES);
        app.preferences.rulerUnits = oldUnits;
        app.displayDialogs = oldDialogs;
    }

    alert("Calques exportés dans " + outDir.fsName);

    // Art layers from the bottom of the stack to the top.
    function collect(container, path, groupsVisible, out) {
        for (var i = container.layers.length - 1; i >= 0; i--) {
            var l = container.layers[i];
            var p = path.concat([l.name]);
            if (l.typename === "LayerSet") {
                collect(l, p, groupsVisible && l.visible, out);
            } else {
                out.push({ layer: l, path: p.join("/"), visible: l.visible, groupsVisible: groupsVisible });
            }
        }
    }

    // Every group shown, every art layer hidden: showing one layer then shows it alone.
    function hideAll(container) {
        for (var i = 0; i < container.layers.length; i++) {
            var l = container.layers[i];
            if (l.typename === "LayerSet") {
                l.visible = true;
                hideAll(l);
            } else {
                l.visible = false;
            }
        }
    }

    function exportPng(d, file) {
        var o = new ExportOptionsSaveForWeb();
        o.format = SaveDocumentType.PNG;
        o.PNG8 = false;
        o.transparency = true;
        o.interlaced = false;
        d.exportDocument(file, ExportType.SAVEFORWEB, o);
    }

    // Same call as applyColorOverlay of the former MastersIcons.jsx.
    function applyColorOverlay(hex) {
        var rgb = new RGBColor();
        rgb.hexValue = hex;
        var desc1 = new ActionDescriptor();
        var ref1 = new ActionReference();
        ref1.putProperty(stringIDToTypeID("property"), stringIDToTypeID("layerEffects"));
        ref1.putEnumerated(stringIDToTypeID("layer"), stringIDToTypeID("ordinal"), stringIDToTypeID("targetEnum"));
        desc1.putReference(stringIDToTypeID("null"), ref1);
        var desc2 = new ActionDescriptor();
        desc2.putUnitDouble(stringIDToTypeID("scale"), stringIDToTypeID("percentUnit"), 100);
        var desc3 = new ActionDescriptor();
        desc3.putBoolean(stringIDToTypeID("enabled"), true);
        desc3.putBoolean(stringIDToTypeID("present"), true);
        desc3.putBoolean(stringIDToTypeID("showInDialog"), true);
        desc3.putEnumerated(stringIDToTypeID("mode"), stringIDToTypeID("blendMode"), stringIDToTypeID("normal"));
        var desc4 = new ActionDescriptor();
        desc4.putDouble(stringIDToTypeID("red"), rgb.red);
        desc4.putDouble(stringIDToTypeID("grain"), rgb.green);
        desc4.putDouble(stringIDToTypeID("blue"), rgb.blue);
        desc3.putObject(stringIDToTypeID("color"), stringIDToTypeID("RGBColor"), desc4);
        desc3.putUnitDouble(stringIDToTypeID("opacity"), stringIDToTypeID("percentUnit"), 100);
        desc2.putObject(stringIDToTypeID("solidFill"), stringIDToTypeID("solidFill"), desc3);
        desc1.putObject(stringIDToTypeID("to"), stringIDToTypeID("layerEffects"), desc2);
        executeAction(stringIDToTypeID("set"), desc1, DialogModes.NO);
    }

    // Same call as the color change of pokemonBG in setPokemon of the former MastersIcons.jsx.
    function applySolidColor(hex) {
        var rgb = new RGBColor();
        rgb.hexValue = hex;
        var desc1 = new ActionDescriptor();
        var ref1 = new ActionReference();
        ref1.putEnumerated(stringIDToTypeID("contentLayer"), stringIDToTypeID("ordinal"), stringIDToTypeID("targetEnum"));
        desc1.putReference(stringIDToTypeID("null"), ref1);
        var desc2 = new ActionDescriptor();
        var desc3 = new ActionDescriptor();
        desc3.putDouble(stringIDToTypeID("red"), rgb.red);
        desc3.putDouble(stringIDToTypeID("grain"), rgb.green);
        desc3.putDouble(stringIDToTypeID("blue"), rgb.blue);
        desc2.putObject(stringIDToTypeID("color"), stringIDToTypeID("RGBColor"), desc3);
        desc1.putObject(stringIDToTypeID("to"), stringIDToTypeID("solidColorLayer"), desc2);
        executeAction(stringIDToTypeID("set"), desc1, DialogModes.NO);
    }

    function pad(n) {
        return ("000" + n).slice(-3);
    }

    function safeName(s) {
        return s.replace(/[^A-Za-z0-9_-]+/g, "_");
    }

    function quote(s) {
        var r = "";
        for (var i = 0; i < s.length; i++) {
            var c = s.charCodeAt(i);
            var ch = s.charAt(i);
            if (ch === "\"" || ch === "\\") r += "\\" + ch;
            else if (c < 32 || c > 126) r += "\\u" + ("0000" + c.toString(16)).slice(-4);
            else r += ch;
        }
        return "\"" + r + "\"";
    }

    function writeManifest(file, d, items) {
        var lines = [];
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            var parts = ["\"path\": " + quote(it.path), "\"visible\": " + it.visible, "\"groupsVisible\": " + it.groupsVisible];
            if (it.slot) parts.push("\"slot\": " + quote(it.slot));
            if (it.file) parts.push("\"file\": " + quote(it.file));
            if (it.variants) {
                var v = [];
                for (var t in it.variants) v.push(quote(String(t)) + ": " + quote(it.variants[t]));
                parts.push("\"variants\": {" + v.join(", ") + "}");
            }
            lines.push("    {" + parts.join(", ") + "}");
        }
        file.encoding = "UTF-8";
        file.lineFeed = "Unix";
        file.open("w");
        file.write("{\n  \"width\": " + d.width.as("px") + ",\n  \"height\": " + d.height.as("px") +
            ",\n  \"layers\": [\n" + lines.join(",\n") + "\n  ]\n}\n");
        file.close();
    }
})();
