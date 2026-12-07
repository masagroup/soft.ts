// *****************************************************************************
// Copyright(c) 2026 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

const integerPattern = /^[+-]?\d+$/
const floatPattern = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/
const infinityPattern = /^([+-]?)(inf|infinity)$/i
const nanPattern = /^[+-]?nan$/i
const hexPattern = /^[0-9a-fA-F]*$/
// RFC 3339, or one of the EMF formats: yyyy-MM-dd'T'HH:mm:ss'.'SSSZ, yyyy-MM-dd'T'HH:mm:ss'.'SSS,
// yyyy-MM-dd'T'HH:mm:ss, yyyy-MM-dd'T'HH:mm, yyyy-MM-dd
const datePattern = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2}|[+-]\d{4})?)?)?$/
const hexDigits = "0123456789ABCDEF"

/** A string without the characters up to U+0020 at its start and its end, as Java String.trim. */
function javaTrim(s: string): string {
    let start = 0
    let end = s.length
    while (start < end && s.charCodeAt(start) <= 0x20) {
        start++
    }
    while (end > start && s.charCodeAt(end - 1) <= 0x20) {
        end--
    }
    return start === 0 && end === s.length ? s : s.substring(start, end)
}

/**
 * The conversions of the values of the data types to and from strings, as the generated factories use them.
 * They are the formats of EMF and soft.go: a value converts to the same string in Go and TypeScript, and an
 * invalid literal throws instead of becoming a zero value or NaN.
 */
export class DataTypeConversions {
    /** The error of a literal that is not a valid value of a data type. */
    static invalidLiteral(literalValue: string, dataTypeName: string): Error {
        return new Error(`the value '${literalValue}' is not a valid literal of '${dataTypeName}'`)
    }

    /** A value converted with String(), null being "": the conversion of a value of another type. */
    static anyToString(instanceValue: any): string {
        return instanceValue == null ? "" : String(instanceValue)
    }

    /** A string, null being "". */
    static stringToString(instanceValue: any): string {
        return typeof instanceValue === "string" ? instanceValue : DataTypeConversions.anyToString(instanceValue)
    }

    /** true or false, in any case, as EMF booleanValueOf. */
    static booleanFromString(literalValue: string, dataTypeName: string): boolean {
        switch (literalValue.toLowerCase()) {
            case "true":
                return true
            case "false":
                return false
            default:
                throw DataTypeConversions.invalidLiteral(literalValue, dataTypeName)
        }
    }

    /** true or false. */
    static booleanToString(instanceValue: any): string {
        return DataTypeConversions.anyToString(instanceValue)
    }

    /**
     * A decimal integer, signed or not; min and max bound it, as the Go type of the data type: none for an int or a
     * long, the range of an int16 for a short. A number holds an integer exactly up to 2^53 - 1 only: a literal out
     * of that range (a long or a big integer of Go or EMF) is invalid, it is not rounded.
     */
    static integerFromString(literalValue: string, dataTypeName: string, min?: number, max?: number): number {
        if (!integerPattern.test(literalValue)) {
            throw DataTypeConversions.invalidLiteral(literalValue, dataTypeName)
        }
        const value = Number(literalValue)
        if (!Number.isSafeInteger(value) || (min !== undefined && value < min) || (max !== undefined && value > max)) {
            throw DataTypeConversions.invalidLiteral(literalValue, dataTypeName)
        }
        return value
    }

    /**
     * A decimal number, Infinity, Inf or NaN, as Go strconv.ParseFloat reads them; a float (float32) out of the
     * range of a float is invalid. The whitespace around the number is ignored, as EMF Double.valueOf and
     * Float.valueOf trim it (Java String.trim: the characters up to U+0020); the one of an integer is not.
     */
    static floatFromString(literalValue: string, dataTypeName: string, float32: boolean = false): number {
        return DataTypeConversions.parseFloat(javaTrim(literalValue), literalValue, dataTypeName, float32)
    }

    /**
     * A decimal number, Infinity, Inf or NaN, as floatFromString but without whitespace around it, as EMF
     * new BigDecimal does not trim it.
     */
    static decimalFromString(literalValue: string, dataTypeName: string): number {
        return DataTypeConversions.parseFloat(literalValue, literalValue, dataTypeName, false)
    }

    private static parseFloat(value: string, literalValue: string, dataTypeName: string, float32: boolean): number {
        if (floatPattern.test(value)) {
            const result = Number(value)
            if (float32 ? Math.abs(Math.fround(result)) === Infinity : !isFinite(result)) {
                throw DataTypeConversions.invalidLiteral(literalValue, dataTypeName)
            }
            return result
        }
        const infinity = infinityPattern.exec(value)
        if (infinity) {
            return infinity[1] === "-" ? -Infinity : Infinity
        }
        if (nanPattern.test(value)) {
            return NaN
        }
        throw DataTypeConversions.invalidLiteral(literalValue, dataTypeName)
    }

    /** A number, with Number.toString. */
    static numberToString(instanceValue: any): string {
        return DataTypeConversions.anyToString(instanceValue)
    }

    /** A byte is a decimal number, as EMF Byte.valueOf: signed as Java writes it, or unsigned; its value is unsigned. */
    static byteFromString(literalValue: string, dataTypeName: string): number {
        return DataTypeConversions.integerFromString(literalValue, dataTypeName, -128, 255) & 0xff
    }

    /** A byte is written signed, as EMF writes a Java byte. */
    static byteToString(instanceValue: any): string {
        return typeof instanceValue === "number" ? String((instanceValue << 24) >> 24) : DataTypeConversions.anyToString(instanceValue)
    }

    /** A char is its code, as EMF Integer.parseInt, or else the character itself if its code is under 256. */
    static charFromString(literalValue: string, dataTypeName: string): number {
        if (integerPattern.test(literalValue)) {
            const value = Number(literalValue)
            if (value >= -2147483648 && value <= 2147483647) {
                if (value < 0 || value > 255) {
                    throw DataTypeConversions.invalidLiteral(literalValue, dataTypeName)
                }
                return value
            }
        }
        const code = literalValue.codePointAt(0)
        if (code === undefined || code >= 256) {
            throw DataTypeConversions.invalidLiteral(literalValue, dataTypeName)
        }
        return code
    }

    /** A char is written as its code, as EMF Integer.toString. */
    static charToString(instanceValue: any): string {
        return DataTypeConversions.anyToString(instanceValue)
    }

    /** Bytes are hexadecimal in either case, as EMF hexStringToBytes: the last digit of an odd length is a byte. */
    static bytesFromString(literalValue: string, dataTypeName: string): Uint8Array {
        if (!hexPattern.test(literalValue)) {
            throw DataTypeConversions.invalidLiteral(literalValue, dataTypeName)
        }
        const size = literalValue.length
        const bytes = new Uint8Array((size + 1) >> 1)
        let i = 0
        for (; i + 1 < size; i += 2) {
            bytes[i >> 1] = parseInt(literalValue.substring(i, i + 2), 16)
        }
        if (i < size) {
            bytes[i >> 1] = parseInt(literalValue[i], 16)
        }
        return bytes
    }

    /** Bytes are written in upper case hexadecimal, as EMF bytesToHexString. */
    static bytesToString(instanceValue: any): string {
        if (!(instanceValue instanceof Uint8Array)) {
            return DataTypeConversions.anyToString(instanceValue)
        }
        let result = ""
        for (let i = 0; i < instanceValue.length; i++) {
            const b = instanceValue[i]
            result += hexDigits[b >> 4] + hexDigits[b & 0xf]
        }
        return result
    }

    /**
     * A date is RFC 3339 (written in UTC with milliseconds) or one of the EMF formats; one without a time zone is in
     * UTC. The empty literal is no date, as the conversion of null.
     */
    static dateFromString(literalValue: string, dataTypeName: string): Date | null {
        if (literalValue === "") {
            return null
        }
        const match = datePattern.exec(literalValue)
        if (match) {
            const [, year, month, day, hours = "0", minutes = "0", seconds = "0", fraction = "", zone] = match
            const fields = [year, month, day, hours, minutes, seconds].map(Number)
            const milliseconds = Number(fraction.substring(0, 3).padEnd(3, "0"))
            // setUTCFullYear and not Date.UTC, which reads the years 0 to 99 as 1900 to 1999
            const date = new Date(0)
            date.setUTCFullYear(fields[0], fields[1] - 1, fields[2])
            date.setUTCHours(fields[3], fields[4], fields[5], milliseconds)
            const time = date.getTime()
            // a field out of its range (month 13, February 30, hour 24...) does not give back its fields
            if (
                date.getUTCFullYear() === fields[0] &&
                date.getUTCMonth() === fields[1] - 1 &&
                date.getUTCDate() === fields[2] &&
                date.getUTCHours() === fields[3] &&
                date.getUTCMinutes() === fields[4] &&
                date.getUTCSeconds() === fields[5]
            ) {
                if (zone === undefined || zone === "Z") {
                    return date
                }
                const offsetHours = Number(zone.substring(1, 3))
                const offsetMinutes = Number(zone.substring(zone.length - 2))
                if (offsetHours < 24 && offsetMinutes < 60) {
                    const offset = (offsetHours * 60 + offsetMinutes) * 60000
                    return new Date(zone[0] === "-" ? time + offset : time - offset)
                }
            }
        }
        throw DataTypeConversions.invalidLiteral(literalValue, dataTypeName)
    }

    /** A date is written in UTC with milliseconds, with Date.toISOString. */
    static dateToString(instanceValue: any): string {
        return instanceValue instanceof Date ? instanceValue.toISOString() : DataTypeConversions.anyToString(instanceValue)
    }
}
