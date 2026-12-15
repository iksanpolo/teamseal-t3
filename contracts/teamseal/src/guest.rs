use super::logic::{self, Caller, Error, Operation, Store};
use alloc::{format, string::String, vec::Vec};

wit_bindgen::generate!({
    world: "teamseal",
    path: "wit",
    generate_all,
});

use exports::z::teamseal::contracts::{GenericInput, Guest};
use host::interfaces::kv_store;
use host::tenant::tenant_context;

struct TenantStore(String);

impl Store for TenantStore {
    fn get(&self, key: &[u8]) -> Result<Option<Vec<u8>>, Error> {
        kv_store::get(&self.0, key).map_err(|_| Error::Storage)
    }

    fn put(&mut self, key: &[u8], value: &[u8]) -> Result<(), Error> {
        kv_store::put(&self.0, key, value).map_err(|_| Error::Storage)
    }

    fn delete(&mut self, key: &[u8]) -> Result<(), Error> {
        kv_store::delete(&self.0, key)
            .map(|_| ())
            .map_err(|_| Error::Storage)
    }
}

fn call(op: Operation, req: GenericInput) -> Result<Vec<u8>, String> {
    let subject = tenant_context::calling_user_did();
    let authenticated = tenant_context::authenticated_did();
    let caller = Caller {
        subject: subject.as_deref(),
        authenticated: authenticated.as_deref(),
        delegated: tenant_context::is_delegated(),
    };
    let tenant = tenant_context::tenant_did();
    if tenant.len() != 20 {
        return Err(Error::Storage.message().into());
    }
    let mut store = TenantStore(format!("z:{}:teamseal", hex::encode(tenant)));
    logic::run(&mut store, caller, op, req.input.as_deref()).map_err(|e| e.message().into())
}

struct Component;

impl Guest for Component {
    fn seal_profile(req: GenericInput) -> Result<Vec<u8>, String> {
        call(Operation::Seal, req)
    }

    fn check_match(req: GenericInput) -> Result<Vec<u8>, String> {
        call(Operation::Check, req)
    }

    fn mutual_reveal(req: GenericInput) -> Result<Vec<u8>, String> {
        call(Operation::Reveal, req)
    }
}

export!(Component);
