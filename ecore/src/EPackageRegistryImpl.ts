// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EFactory, EPackage, EPackageRegistry, getEcorePackage } from "./internal.js"

function factoryNsURI(factory: EFactory): string {
    const ePackage = factory.getEPackage()
    if (!ePackage) {
        throw new Error("the factory has no package")
    }
    return ePackage.getNsURI()
}

export class EPackageRegistryImpl implements EPackageRegistry {
    private _packages: Map<string, EPackage>
    private _factories: Map<string, EFactory> | null = null
    private _delegate: EPackageRegistry | null
    private static _instance: EPackageRegistryImpl | null = null

    public static getInstance(): EPackageRegistryImpl {
        if (!this._instance) {
            const instance = new EPackageRegistryImpl()
            instance.registerPackage(getEcorePackage())
            this._instance = instance
        }
        return this._instance
    }

    constructor(delegate: EPackageRegistry | null = null) {
        this._packages = new Map<string, EPackage>()
        this._delegate = delegate
    }

    registerPackage(pack: EPackage): void {
        this._packages.set(pack.getNsURI(), pack)
    }
    // unregisterPackage removes pack, not another package of its nsURI, and finds it under the nsURI it
    // was registered with when its nsURI changed since (soft.ts audit D14)
    unregisterPackage(pack: EPackage): void {
        const nsURI = pack.getNsURI()
        if (this._packages.get(nsURI) === pack) {
            this._packages.delete(nsURI)
            return
        }
        for (const [key, value] of this._packages) {
            if (value === pack) {
                this._packages.delete(key)
            }
        }
    }

    getPackage(nsURI: string): EPackage | null {
        const p = this._packages.get(nsURI)
        if (p) {
            return p
        } else {
            if (this._delegate) {
                return this._delegate.getPackage(nsURI)
            }
        }
        return null
    }

    putFactory(nsURI: string, factory: EFactory): void {
        if (!this._factories) {
            this._factories = new Map<string, EFactory>()
        }
        this._factories.set(nsURI, factory)
    }

    removeFactory(nsURI: string): void {
        this._factories?.delete(nsURI)
    }

    registerFactory(factory: EFactory): void {
        this.putFactory(factoryNsURI(factory), factory)
    }

    unregisterFactory(factory: EFactory): void {
        this.removeFactory(factoryNsURI(factory))
    }

    getFactory(nsURI: string): EFactory | null {
        const f = this._factories?.get(nsURI)
        if (f) {
            return f
        }
        const p = this._packages.get(nsURI)
        if (p) {
            return p.getEFactoryInstance()
        } else {
            if (this._delegate) {
                return this._delegate.getFactory(nsURI)
            }
        }
        return null
    }
}
