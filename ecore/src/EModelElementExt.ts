// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EAnnotation, EModelElementImpl, ENamedElement, EObject, EObjectList, EStructuralFeature } from "./internal.js"

export function isEAnnotation(o: any): o is EAnnotation {
    return typeof o === "object" && o !== null && "getDetails" in o
}

export function isENamedElement(o: any): o is ENamedElement {
    return typeof o === "object" && o !== null && "getName" in o
}

// escapes s as a fragment segment, as go url.PathEscape does: "/", "?", "#", "%" and the
// characters that are not allowed in a uri are escaped, and so are "!", "'", "(", ")" and "*",
// which encodeURIComponent keeps (soft.ts audit D13). A trailing ".<digits>" is escaped too, as it
// would otherwise be read as a count.
function escapeSegment(s: string): string {
    const escaped = encodeURIComponent(s)
        .replace(/%(24|26|2B|3A|3D|40)/g, (c) => decodeURIComponent(c))
        .replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())
    return escaped.replace(/\.(\d+)$/, "%2E$1")
}

// isWellFormed reports whether s has no lone surrogate: such a string has no utf-8 form to escape,
// encodeURIComponent throws on it (soft.ts audit D13)
function isWellFormed(s: string): boolean {
    return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s)
}

function unescapeSegment(s: string): string {
    try {
        return decodeURIComponent(s)
    } catch {
        return s
    }
}

function parseCount(s: string): number {
    return /^\d+$/.test(s) ? parseInt(s) : NaN
}

export class EModelElementExt extends EModelElementImpl {
    constructor() {
        super()
    }

    getEAnnotation(source: string): EAnnotation | null {
        if (this._eAnnotations) {
            for (const annotation of this._eAnnotations) {
                if (annotation.getSource() == source) {
                    return annotation
                }
            }
        }
        return null
    }

    eObjectForFragmentSegment(uriFragmentSegment: string): EObject | null {
        if (uriFragmentSegment && uriFragmentSegment.length > 0) {
            // Is the first character a special character, i.e., something other than '@'?
            const firstCharacter = uriFragmentSegment.charAt(0)
            if (firstCharacter != "@") {
                // Is it the start of a source URI of an annotation?
                if (firstCharacter == "%") {
                    // Find the closing '%' and make sure it's not just the opening '%'
                    const index = uriFragmentSegment.lastIndexOf("%")
                    let hasCount = false
                    if (index != 0) {
                        hasCount = uriFragmentSegment[index + 1] == "."
                        if (index == uriFragmentSegment.length - 1 || hasCount) {
                            // Decode all encoded characters.
                            let source = ""
                            const encodedSource = uriFragmentSegment.slice(1, index)
                            if (encodedSource != "%") {
                                source = unescapeSegment(encodedSource)
                            }

                            // Check for a count, i.e., a '.' followed by a number.
                            let count = 0
                            if (hasCount) {
                                const i = parseCount(uriFragmentSegment.slice(index + 2))
                                if (!isNaN(i)) {
                                    count = i
                                }
                            }

                            // Look for the annotation with the matching source.
                            for (const eObject of this.eContents()) {
                                if (isEAnnotation(eObject)) {
                                    const otherSource = eObject.getSource()
                                    if (eObject.getSource() == source) {
                                        if (count == 0) {
                                            return eObject
                                        }
                                        count--
                                    }
                                }
                            }
                            return null
                        }
                    }
                }

                // Look for trailing count.
                const index = uriFragmentSegment.lastIndexOf(".")
                let name = index != -1 ? uriFragmentSegment.slice(0, index) : uriFragmentSegment
                let count = 0
                if (index != -1) {
                    const i = parseCount(uriFragmentSegment.slice(index + 1))
                    if (isNaN(i)) {
                        name = uriFragmentSegment
                    } else {
                        count = i
                    }
                }

                if (name == "%") {
                    name = ""
                } else {
                    name = unescapeSegment(name)
                }

                for (const eObject of this.eContents()) {
                    if (isENamedElement(eObject)) {
                        if (eObject.getName() == name) {
                            if (count == 0) {
                                return eObject
                            }
                            count--
                        }
                    }
                }
                return null
            }
        }
        return super.eObjectForFragmentSegment(uriFragmentSegment)
    }

    // eURIFragmentSegment names an element by its name, an annotation by its source; one whose name
    // or source has a lone surrogate gets the segment of its index, which a uri can hold
    eURIFragmentSegment(feature: EStructuralFeature, o: EObject): string {
        if (isENamedElement(o) && isWellFormed(o.getName() ?? "")) {
            let count = 0
            let name = o.getName()
            for (const otherObject of (this.eContents() as EObjectList<EObject>).getUnResolvedList()) {
                if (otherObject == o) {
                    break
                }
                if (isENamedElement(otherObject) && otherObject.getName() == name) {
                    count++
                }
            }
            if (name.length == 0) {
                name = "%"
            } else {
                name = escapeSegment(name)
            }
            if (count > 0) {
                return name + "." + count.toString()
            }
            return name
        }
        if (isEAnnotation(o) && isWellFormed(o.getSource() ?? "")) {
            let count = 0
            for (const otherObject of this.eContents()) {
                if (otherObject == o) {
                    break
                }
                if (isEAnnotation(otherObject) && otherObject.getSource() == o.getSource()) {
                    count++
                }
            }

            let result = "%"
            if (!o.getSource() || o.getSource().length == 0) {
                result += "%"
            } else {
                result += escapeSegment(o.getSource())
            }
            result += "%"
            if (count > 0) {
                result += "." + count.toString()
            }
            return result
        }
        return super.eURIFragmentSegment(feature, o)
    }
}
