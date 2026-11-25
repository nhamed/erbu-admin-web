# Erbu.Admin.Bff — secrets et authentification

## Connexion

Le BFF ne fabrique plus aucune identité. Une page d'administration envoie le jeton de l'opérateur connecté, et YARP le transmet tel quel aux services. Les routes admin exigent le rôle `Admin` ou `Operator`, dans **tous** les environnements.

`Auth:DevSecret` est refusé au démarrage : le contournement d'authentification de développement est supprimé.

## Clé d'administration de la recherche géo

`Secrets:GeoSearchAdminKey` n'est plus dans Git. Sans elle, le BFF refuse de démarrer.

- En développement, utiliser les user-secrets du projet :

  ```powershell
  cd bff/src/Erbu.Admin.Bff
  dotnet user-secrets set "Secrets:GeoSearchAdminKey" "<clé fournie par le propriétaire>"
  ```

- Ailleurs, utiliser la variable d'environnement `Secrets__GeoSearchAdminKey`.

L'ancienne valeur a été commitée : elle est à changer côté GeocodingService.
