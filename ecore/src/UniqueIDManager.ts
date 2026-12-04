// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import id128 from "id128"
import { EObject, EObjectIDManager } from "./internal.js"

type Primitive = string | number

export abstract class UniqueIDManager<ID, K extends Primitive> implements EObjectIDManager {
    private _detachedToID: WeakMap<EObject, ID> = new WeakMap<EObject, ID>()
    private _objectToID: Map<EObject, ID> = new Map<EObject, ID>()
    private _idToObject: Map<K | undefined, EObject> = new Map<K | undefined, EObject>()

    abstract newID(): ID
    // toKey returns the key of id, undefined for no id
    abstract toKey(id: ID | undefined): K | undefined
    // toID returns the id of v, undefined when v is no id
    abstract toID(v: any): ID | undefined
    abstract isValid(id: ID | undefined): id is ID
    abstract setCurrent(id: ID): void

    private setObjectID(eObject: EObject, newID: ID | undefined) {
        if (this._objectToID.has(eObject)) {
            const oldID = this._objectToID.get(eObject)!
            const oldKey = this.toKey(oldID)
            this._idToObject.delete(oldKey)
        }

        if (this.isValid(newID)) {
            const newKey = this.toKey(newID)
            // an id given to an object is taken from its previous owner
            const previous = this._idToObject.get(newKey)
            if (previous && previous !== eObject) this._objectToID.delete(previous)
            this.setCurrent(newID)
            this._objectToID.set(eObject, newID)
            this._idToObject.set(newKey, eObject)
        } else {
            this._objectToID.delete(eObject)
        }
    }

    clear(): void {
        this._detachedToID = new WeakMap<EObject, ID>()
        this._objectToID.clear()
        this._idToObject.clear()
    }

    register(eObject: EObject): void {
        if (!this._objectToID.has(eObject)) {
            let newID = this._detachedToID.get(eObject)
            if (newID == undefined) {
                newID = this.newID()
            } else {
                this._detachedToID.delete(eObject)
                // a detached id given to another object since stays with it
                const owner = this._idToObject.get(this.toKey(newID))
                if (owner && owner !== eObject) {
                    newID = this.newID()
                }
            }
            this.setObjectID(eObject, newID)
        }
    }

    unRegister(eObject: EObject): void {
        const id = this._objectToID.get(eObject)
        if (id != undefined) {
            const key = this.toKey(id)
            this._idToObject.delete(key)
            this._objectToID.delete(eObject)
            this._detachedToID.set(eObject, id)
        }
    }

    setID(eObject: EObject, id: any): void {
        const newID = this.toID(id)
        this.setObjectID(eObject, newID)
    }

    getID(eObject: EObject): any {
        return this._objectToID.get(eObject)
    }

    // getEObject returns null for an id of no object (soft.go)
    getEObject(aid: any): EObject | null {
        let id: ID | undefined
        let eObject = undefined as EObject | undefined
        try {
            id = this.toID(aid)
        } catch {
            // not an id of this manager
            return null
        }
        const key = this.toKey(id)
        if (key != undefined) {
            eObject = this._idToObject.get(key)
        }
        return eObject ?? null
    }

    getDetachedID(eObject: EObject): any {
        return this._detachedToID.get(eObject)
    }
}

export class UUIDManager extends UniqueIDManager<id128.Uuid4, string> {
    newID(): id128.Uuid4 {
        return id128.Uuid4.generate()
    }

    isValid(id: id128.Uuid4 | undefined): id is id128.Uuid4 {
        return id != undefined
    }

    toID(v: any): id128.Uuid4 | undefined {
        if (v instanceof id128.Uuid4.type) {
            return v
        } else if (typeof v === "string") {
            return id128.Uuid4.fromCanonical(v)
        } else if (v instanceof Uint8Array) {
            return id128.Uuid4.construct(v)
        }
        return undefined
    }

    toKey(id: id128.Uuid4 | undefined): string | undefined {
        return id ? id.toRaw() : undefined
    }

    setCurrent(id: id128.Uuid4): void {}
}

export class ULIDManager extends UniqueIDManager<id128.Ulid, string> {
    newID(): id128.Ulid {
        return id128.Ulid.generate()
    }

    isValid(id: id128.Ulid | undefined): id is id128.Ulid {
        return id != undefined
    }

    isID(id: id128.Ulid): boolean {
        return true
    }
    toID(v: any): id128.Ulid | undefined {
        if (v instanceof id128.Ulid.type) {
            return v
        } else if (typeof v === "string") {
            return id128.Ulid.fromCanonical(v)
        } else if (v instanceof Uint8Array) {
            return id128.Ulid.construct(v)
        }
        return undefined
    }

    toKey(id: id128.Ulid | undefined): string | undefined {
        return id ? id.toRaw() : undefined
    }

    setCurrent(id: id128.Ulid): void {}
}

export class IncrementalIDManager extends UniqueIDManager<number, number> {
    private _id: number = 0

    newID(): number {
        return this._id++
    }

    isValid(id: number | undefined): id is number {
        return id !== undefined && id >= 0
    }

    // toID returns undefined for undefined or null, which removes the id; another value that is not
    // an id, negative, not a safe integer, or a text other than the decimal of an id ("+1", "01"),
    // is an error: it removed the id, or gave an object several texts
    toID(v: any): number | undefined {
        if (v === undefined || v === null) {
            return undefined
        }
        let id: number
        if (typeof v === "string") {
            if (!/^(0|[1-9]\d*)$/.test(v)) {
                throw new Error(`id '${v}' is not the decimal of an id`)
            }
            id = Number(v)
        } else if (typeof v === "number" || typeof v === "bigint") {
            id = Number(v)
        } else {
            throw new Error(`id '${String(v)}' not supported by IncrementalIDManager`)
        }
        if (!Number.isSafeInteger(id) || id < 0) {
            throw new Error(`id '${String(v)}' out of range`)
        }
        return id
    }

    toKey(id: number | undefined): number | undefined {
        return id
    }

    setCurrent(id: number): void {
        // the next generated id must be greater than any registered id
        this._id = Math.max(id + 1, this._id)
    }
}
