import { createDataView, ensureUint8Array } from "../utils/TypedArray.js"
import { utf8Decode } from "../utils/UTF8.js"
import { ExtensionCodec, ExtensionCodecType } from "./Extension.js"
import * as Types from "./Types.js"

function prettyByte(byte: number): string {
    return `${byte < 0 ? "-" : ""}0x${Math.abs(byte).toString(16).padStart(2, "0")}`
}

function uncomplement(val: number, bitwidth: number) {
    const isnegative = val & (1 << (bitwidth - 1))
    const boundary = 1 << bitwidth
    const minval = -boundary
    const mask = boundary - 1
    return isnegative ? minval + (val & mask) : val
}

export type DecoderOptions = Partial<
    Readonly<{
        extensionCodec: ExtensionCodecType
    }>
>

export class Decoder {
    private readonly _extensionCodec: ExtensionCodecType

    private _pos: number
    private _view: DataView
    private _bytes: Uint8Array

    constructor(buffer: ArrayLike<number> | BufferSource, options?: DecoderOptions) {
        this._extensionCodec = options?.extensionCodec ?? ExtensionCodec.defaultCodec
        this._bytes = ensureUint8Array(buffer)
        this._view = createDataView(this._bytes)
        this._pos = 0
    }

    // remaining returns the number of bytes left to read
    remaining(): number {
        return this._bytes.byteLength - this._pos
    }

    // checkRemaining throws if the input has less than len bytes left: a length read from the
    // input is not trusted
    private checkRemaining(len: number) {
        if (len > this.remaining()) {
            throw new Error(`invalid length ${len}: only ${this.remaining()} bytes left`)
        }
    }

    decode(): unknown {
        const code = this.readU8()
        if (Types.isFixedNum(code)) {
            return uncomplement(code, 8)
        }
        if (Types.isFixedString(code)) {
            return this.string(code)
        }

        switch (code) {
            case Types.Nil:
                return null
            case Types.False:
            case Types.True:
                return this.bool(code)
            case Types.Float:
            case Types.Double:
            case Types.Uint8:
            case Types.Uint16:
            case Types.Uint32:
            case Types.Uint64:
            case Types.Int8:
            case Types.Int16:
            case Types.Int32:
            case Types.Int64:
                return this.number(code)
            case Types.Bin8:
            case Types.Bin16:
            case Types.Bin32:
                return this.bytes(code)
            case Types.Str8:
            case Types.Str16:
            case Types.Str32:
                return this.string(code)
            case Types.FixExt1:
            case Types.FixExt2:
            case Types.FixExt4:
            case Types.FixExt8:
            case Types.FixExt16:
            case Types.Ext8:
            case Types.Ext16:
            case Types.Ext32:
                return this.decodeExt(code)
        }
        throw new Error(`Unrecognized type byte: ${prettyByte(code)} decoding any`)
    }

    decodeBoolean(): boolean {
        const code = this.readU8()
        return this.bool(code)
    }

    private bool(code: number): boolean {
        switch (code) {
            case Types.True:
                return true
            case Types.False:
                return false
        }
        throw new Error(`Unrecognized type byte: ${prettyByte(code)}`)
    }

    decodeNumber(): number {
        const code = this.readU8()
        return this.number(code)
    }

    private number(code: number): number {
        if (code === Types.Nil) {
            return 0
        }
        if (Types.isFixedNum(code)) {
            return uncomplement(code, 8)
        }
        switch (code) {
            case Types.Uint8:
                return this.readU8()
            case Types.Int8:
                return this.readI8()
            case Types.Uint16:
                return this.readU16()
            case Types.Int16:
                return this.readI16()
            case Types.Uint32:
                return this.readU32()
            case Types.Int32:
                return this.readI32()
            case Types.Uint64:
                return this.readU64()
            case Types.Int64:
                return this.readI64()
            case Types.Float:
                return this.readF32()
            case Types.Double:
                return this.readF64()
        }
        throw new Error(`Unrecognized type byte: ${prettyByte(code)}`)
    }

    // decodeBigInt decodes an integer as a bigint, exactly: a 64-bit value beyond 2^53 is not
    // rounded as decodeNumber rounds it
    decodeBigInt(): bigint {
        const code = this.readU8()
        if (code === Types.Uint64) {
            const value = this._view.getBigUint64(this._pos)
            this._pos += 8
            return value
        }
        if (code === Types.Int64) {
            const value = this._view.getBigInt64(this._pos)
            this._pos += 8
            return value
        }
        const value = this.number(code)
        if (!Number.isInteger(value)) {
            throw new Error(`invalid integer ${value}`)
        }
        return BigInt(value)
    }

    // decodeNil reads a nil when it is next, and returns whether it was.
    decodeNil(): boolean {
        if (this._bytes[this._pos] === Types.Nil) {
            this._pos++
            return true
        }
        return false
    }

    isStringNext(): boolean {
        const code = this._bytes[this._pos]
        return Types.isFixedString(code) || code === Types.Str8 || code === Types.Str16 || code === Types.Str32
    }

    decodeString(): string {
        const code = this.readU8()
        return this.string(code)
    }

    private string(code: number): string {
        if (code === Types.Nil) {
            return ""
        }
        const len = this.bytesLen(code)
        this.checkRemaining(len)
        let str = ""
        if (len > 0) {
            str = utf8Decode(this._bytes, this._pos, len)
        }
        this._pos += len
        return str
    }

    decodeBinary(): Uint8Array | null {
        const code = this.readU8()
        return this.bytes(code)
    }

    private bytes(code: number): Uint8Array | null {
        if (code === Types.Nil) {
            return null
        }
        const len = this.bytesLen(code)
        this.checkRemaining(len)
        // a copy: a view would share the input buffer, which its caller may reuse, and keep all of it
        // alive (soft.ts audit C07)
        const bytes = this._bytes.slice(this._pos, this._pos + len)
        this._pos += len
        return bytes
    }

    private bytesLen(c: number): number {
        if (Types.isFixedString(c)) {
            return c & Types.FixedStrMask
        }

        switch (c) {
            case Types.Str8:
            case Types.Bin8:
                return this.readU8()
            case Types.Str16:
            case Types.Bin16:
                return this.readU16()
            case Types.Str32:
            case Types.Bin32:
                return this.readU32()
        }
        throw new Error(`invalid code type byte: ${prettyByte(c)} decoding string/bytes length`)
    }

    private decodeExt(c: number) {
        const extLen = this.parseExtLen(c)
        const extID = this.readI8()
        this.checkRemaining(extLen)
        const data = this._bytes.subarray(this._pos, this._pos + extLen)
        this._pos += extLen
        return this._extensionCodec.decode(data, extID)
    }

    private parseExtLen(c: number): number {
        switch (c) {
            case Types.FixExt1:
                return 1
            case Types.FixExt2:
                return 2
            case Types.FixExt4:
                return 4
            case Types.FixExt8:
                return 8
            case Types.FixExt16:
                return 16
            case Types.Ext8:
                return this.readU8()
            case Types.Ext16:
                return this.readU16()
            case Types.Ext32:
                return this.readU32()
            default:
                return 0
        }
    }

    private readU8(): number {
        const value = this._view.getUint8(this._pos)
        this._pos++
        return value
    }

    private readI8(): number {
        const value = this._view.getInt8(this._pos)
        this._pos++
        return value
    }

    private readU16(): number {
        const value = this._view.getUint16(this._pos)
        this._pos += 2
        return value
    }

    private readI16(): number {
        const value = this._view.getInt16(this._pos)
        this._pos += 2
        return value
    }

    private readU32(): number {
        const value = this._view.getUint32(this._pos)
        this._pos += 4
        return value
    }

    private readI32(): number {
        const value = this._view.getInt32(this._pos)
        this._pos += 4
        return value
    }

    private readU64(): number {
        const high = this._view.getUint32(this._pos)
        const low = this._view.getUint32(this._pos + 4)
        const value = high * 0x1_0000_0000 + low
        this._pos += 8
        return value
    }

    private readI64(): number {
        const high = this._view.getInt32(this._pos)
        const low = this._view.getUint32(this._pos + 4)
        const value = high * 0x1_0000_0000 + low
        this._pos += 8
        return value
    }

    private readF32(): number {
        const value = this._view.getFloat32(this._pos)
        this._pos += 4
        return value
    }

    private readF64(): number {
        const value = this._view.getFloat64(this._pos)
        this._pos += 8
        return value
    }
}
