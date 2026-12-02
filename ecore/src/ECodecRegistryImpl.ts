// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { BinaryCodec } from "./BinaryCodec.js"
import { ECodec } from "./ECodec.js"
import { ECodecRegistry } from "./ECodecRegistry.js"
import { NoCodec } from "./NoCodec.js"
import { EcoreCodec } from "./XMICodec.js"
import { XMLCodec } from "./XMLCodec.js"
import { URI } from "./internal.js"

export class ECodecRegistryImpl implements ECodecRegistry {
    private _protocolToCodec: Map<string, ECodec>
    private _extensionToCodec: Map<string, ECodec>
    private _delegate: ECodecRegistry | undefined
    private static _instance: ECodecRegistryImpl | null = null

    public static getInstance(): ECodecRegistryImpl {
        if (!this._instance) {
            const instance = new ECodecRegistryImpl()
            instance._extensionToCodec.set("ecore", new EcoreCodec())
            instance._extensionToCodec.set("xml", new XMLCodec())
            instance._extensionToCodec.set("bin", new BinaryCodec())
            instance._protocolToCodec.set("memory", new NoCodec())
            this._instance = instance
        }
        return this._instance
    }

    public constructor(delegate?: ECodecRegistry) {
        this._protocolToCodec = new Map<string, ECodec>()
        this._extensionToCodec = new Map<string, ECodec>()
        this._delegate = delegate
    }

    getCodec(uri: URI | null): ECodec | null {
        let factory: ECodec | undefined
        // a resource without uri has only the default codec
        if (uri) {
            factory = this._protocolToCodec.get(uri.scheme)
            if (factory) {
                return factory
            }
            const ndx = uri.path?.lastIndexOf(".") ?? -1
            if (ndx != -1) {
                const extension = uri.path.slice(ndx + 1)
                factory = this._extensionToCodec.get(extension)
                if (factory) {
                    return factory
                }
            }
        }
        factory = this._extensionToCodec.get("*")
        if (factory) {
            return factory
        }
        if (this._delegate) {
            return this._delegate.getCodec(uri)
        }
        return null
    }

    getProtocolToCodecMap(): Map<string, ECodec> {
        return this._protocolToCodec
    }

    getExtensionToCodecMap(): Map<string, ECodec> {
        return this._extensionToCodec
    }
}
