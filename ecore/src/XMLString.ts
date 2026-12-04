// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

// escapeXML escapes only what XML requires, as EMF does: '&', '<' and '>', a '"' in an attribute, and
// the white spaces a parser would normalize. An apostrophe stays an apostrophe.
function escapeXML(str: string, isAttribute: boolean = false): string {
    if (!str) return str
    // a parser normalizes a carriage return to a line feed: it is kept as a reference
    let res = str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#13;")
    if (isAttribute) {
        // a parser normalizes the white spaces of an attribute value: they are kept as references
        res = res.replace(/"/g, "&quot;").replace(/\n/g, "&#xA;").replace(/\t/g, "&#x9;")
    }
    return res
}

// isXMLCharacter reports whether the UTF-16 code unit c, the code unit after it being next, starts a
// character of the Char production of XML 1.0: not a control character other than tab, line feed and
// carriage return, not U+FFFE or U+FFFF, and not a surrogate that is not part of a pair
function isXMLCharacter(c: number, next: number): boolean {
    if (c >= 0x20 && c <= 0xd7ff) return true
    if (c == 0x09 || c == 0x0a || c == 0x0d) return true
    if (c >= 0xe000 && c <= 0xfffd) return true
    return c >= 0xd800 && c <= 0xdbff && next >= 0xdc00 && next <= 0xdfff
}

// invalidXMLCharacter returns a message telling the first character of str that no XML document can
// hold, as EMF's XMLSaveImpl.Escape reports it, or "" when str can be written
export function invalidXMLCharacter(str: string): string {
    for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i)
        if (c >= 0x20 && c <= 0xd7ff) continue
        const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0
        if (!isXMLCharacter(c, next)) {
            return `An invalid XML character (Unicode: 0x${c.toString(16).toUpperCase()}) was found`
        }
        if (c >= 0xd800 && c <= 0xdbff) i++
    }
    return ""
}

class XMLStringSegment {
    buffer: string = ""
    lineWidth: number = 0
}

export class XMLString {
    segments: XMLStringSegment[]
    currentSegment: XMLStringSegment
    firstElementMark: XMLStringSegment | null = null
    lineWidth: number = Number.MAX_SAFE_INTEGER
    depth: number = 0
    indentation: string = "    "
    indents: string[] = [""]
    lastElementIsStart: boolean = false
    lastElementHasText: boolean = false
    elementNames: string[] = []
    // called with a message for a value holding a character no XML document can hold: written as
    // is, it would make the document unreadable
    onInvalidCharacter: ((message: string) => void) | null = null

    constructor() {
        this.currentSegment = new XMLStringSegment()
        this.segments = [this.currentSegment]
    }

    toString(): string {
        let result = ""
        for (const segment of this.segments) {
            result += segment.buffer
        }
        return result
    }

    async write(stream: WritableStream): Promise<void> {
        const w = stream.getWriter()
        try {
            for (const segment of this.segments) {
                await w.write(segment.buffer)
            }
        } finally {
            w.releaseLock()
        }
    }

    add(s: string) {
        if (this.lineWidth != Number.MAX_SAFE_INTEGER) {
            this.currentSegment.lineWidth += s.length
        }
        this.currentSegment.buffer += s
    }

    addLine() {
        this.add("\n")
        this.currentSegment.lineWidth = 0
    }

    startElement(name: string) {
        if (this.lastElementIsStart) {
            this.closeStartElement()
        }
        this.elementNames.push(name)
        if (name.length > 0) {
            this.depth++
            this.add(this.getElementIndent())
            this.add("<")
            this.add(name)
            this.lastElementIsStart = true
            if (this.firstElementMark == null) {
                this.firstElementMark = this.mark()
            }
        }
    }

    closeStartElement() {
        this.add(">")
        this.addLine()
        this.lastElementIsStart = false
    }

    endElement() {
        if (this.lastElementIsStart) {
            this.endEmptyElement()
        } else if (this.lastElementHasText) {
            // text was written inline after the start tag: close the element on the same line
            const name = this.removeLast()
            if (name != "") {
                this.add("</")
                this.add(name)
                this.add(">")
                this.addLine()
            }
            this.lastElementHasText = false
        } else {
            const name = this.removeLast()
            if (name != "") {
                this.add(this.getElementIndentWithExtra(1))
                this.add("</")
                this.add(name)
                this.add(">")
                this.addLine()
            }
        }
    }

    endEmptyElement() {
        this.removeLast()
        this.add("/>")
        this.addLine()
        this.lastElementIsStart = false
    }

    removeLast(): string {
        // the name of the element started last: an element is ended after it is started
        const result = this.elementNames.pop()!
        if (result != "") {
            this.depth--
        }
        return result
    }

    addAttribute(name: string, value: string) {
        this.startAttribute(name)
        this.addAttributeContent(value)
        this.endAttribute()
    }

    startAttribute(name: string) {
        if (this.currentSegment.lineWidth > this.lineWidth) {
            this.addLine()
            this.add(this.getAttributeIndent())
        } else {
            this.add(" ")
        }
        this.add(name)
        this.add('="')
    }

    addAttributeContent(content: string) {
        this.add(this.escape(content, true))
    }

    private escape(content: string, isAttribute: boolean): string {
        if (this.onInvalidCharacter && content) {
            const message = invalidXMLCharacter(content)
            if (message) {
                const where = isAttribute ? "attribute value" : "element content"
                this.onInvalidCharacter(`${message} in the ${where}: ${JSON.stringify(content)}`)
            }
        }
        return escapeXML(content, isAttribute)
    }

    endAttribute() {
        this.add('"')
    }

    addNil(name: string) {
        if (this.lastElementIsStart) {
            this.closeStartElement()
        }

        this.depth++
        this.add(this.getElementIndent())
        this.add("<")
        this.add(name)
        if (this.currentSegment.lineWidth > this.lineWidth) {
            this.addLine()
            this.add(this.getAttributeIndent())
        } else {
            this.add(" ")
        }
        this.add('xsi:nil="true"/>')
        this.depth--
        this.addLine()
        this.lastElementIsStart = false
    }

    addContent(name: string, content: string) {
        if (this.lastElementIsStart) {
            this.closeStartElement()
        }
        this.depth++
        this.add(this.getElementIndent())
        this.add("<")
        this.add(name)
        // the root element of a document root of simple type: the namespaces are declared on it
        if (this.firstElementMark == null) {
            this.firstElementMark = this.mark()
        }
        this.add(">")
        this.add(this.escape(content, false))
        this.add("</")
        this.depth--
        this.add(name)
        this.add(">")
        this.addLine()
        this.lastElementIsStart = false
    }

    // addContentValue closes the open start tag and appends the text as the element's content;
    // endElement keeps the closing tag on the same line.
    addContentValue(content: string) {
        if (this.lastElementIsStart) {
            this.add(">")
            this.lastElementIsStart = false
        }
        this.add(this.escape(content, false))
        this.lastElementHasText = true
    }

    getElementIndent(): string {
        return this.getElementIndentWithExtra(0)
    }

    getElementIndentWithExtra(extra: number): string {
        const nesting = this.depth + extra - 1
        for (let i = this.indents.length - 1; i < nesting; i++) {
            this.indents.push(this.indents[i] + "  ")
        }
        return this.indents[nesting]
    }

    getAttributeIndent(): string {
        const nesting = this.depth + 1
        for (let i = this.indents.length - 1; i < nesting; i++) {
            this.indents.push(this.indents[i] + "  ")
        }
        return this.indents[nesting]
    }

    mark(): XMLStringSegment {
        const r = this.currentSegment
        // the line goes on in the new segment: its width starts at the one of the marked segment
        this.currentSegment = new XMLStringSegment()
        this.currentSegment.lineWidth = r.lineWidth
        this.segments.push(this.currentSegment)
        return r
    }

    resetToFirstElementMark() {
        this.resetToMark(this.firstElementMark)
    }

    resetToMark(segment: XMLStringSegment | null) {
        if (segment) {
            this.currentSegment = segment
        }
        // as EMF, the attributes added at the mark are indented as the ones of a top level element
        this.depth++
    }
}
