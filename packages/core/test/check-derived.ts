import { checkDerived } from '../src'

/*
 * Set up by `pnpm test:derived`: every test runs with the databases of the core checking each
 * result they give against one worked out from nothing (`checkDerived`), so that a query that reads
 * something without its reader, or a change the engine misses, fails the test that met it.
 */
checkDerived(true)
